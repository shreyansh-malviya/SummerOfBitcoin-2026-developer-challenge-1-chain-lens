import hashlib
from typing import List, Dict, Any
from .reader import ByteCursor
from .utils.script_parser import classify_output_script, classify_input_script, disassemble_script, parse_op_return_payload

def double_sha256(data: bytes) -> bytes:
    """Returns the double SHA-256 hash of the input data."""
    return hashlib.sha256(hashlib.sha256(data).digest()).digest()

class TransactionParser:
    def __init__(self, raw_tx_hex: str = None, cursor: ByteCursor = None):
        if cursor is not None:
            self.cursor = cursor
            self.raw_tx_bytes = None # We will capture this during parsing
            self.start_offset = self.cursor.offset
        elif raw_tx_hex is not None:
            self.raw_tx_bytes = bytes.fromhex(raw_tx_hex)
            self.cursor = ByteCursor(self.raw_tx_bytes)
            self.start_offset = 0
        else:
            raise ValueError("Must provide either raw_tx_hex or cursor")

        # Basic transaction flags
        self.is_segwit = False
        
        # Parsed entities
        self.version = 0
        self.inputs = []
        self.outputs = []
        self.locktime = 0

    def parse(self) -> Dict[str, Any]:
        """Parses the entire transaction from the cursor and returns a structured dictionary."""
        # 1. Version
        self.version = self.cursor.read_uint32()

        marker_flag = self.cursor.peek_bytes(2)
        if marker_flag == b'\x00\x01':
            self.is_segwit = True
            self.cursor.read_bytes(2) # Consume the marker and flag

        # 3. Inputs
        input_count = self.cursor.read_varint()
        for _ in range(input_count):
            txin = self._parse_input()
            self.inputs.append(txin)

        # 4. Outputs
        output_count = self.cursor.read_varint()
        for _ in range(output_count):
            txout = self._parse_output()
            self.outputs.append(txout)

        # 5. Witness Data (if SegWit)
        if self.is_segwit:
            for txin in self.inputs:
                txin['witness'] = self._parse_witness_block()
        else:
            for txin in self.inputs:
                txin['witness'] = []
                
        # 5b. Classify Inputs and handle witness script asm
        for txin in self.inputs:
            txin['script_type'] = classify_input_script(txin['script_sig_hex'], txin['witness'])
            if txin['script_type'] in ["p2wsh", "p2sh-p2wsh"] and len(txin['witness']) > 0:
                txin['witness_script_asm'] = disassemble_script(txin['witness'][-1])

        # 6. Locktime
        self.locktime = self.cursor.read_uint32()

        # Capture the raw tx bytes consumed
        end_offset = self.cursor.offset
        self.raw_tx_bytes = self.cursor.data[self.start_offset:end_offset]

        # Build Locktime details
        if self.locktime == 0:
            self.locktime_type = "none"
        elif self.locktime < 500000000:
            self.locktime_type = "block_height"
        else:
            self.locktime_type = "unix_timestamp"

        # Calculate Weight & Vbytes (BIP141)
        # Weight = (Base Size * 4) + Total Size
        # Base Size = Size of tx with witness data stripped
        
        # We can calculate Total Size by looking at how many bytes the cursor consumed for this tx
        total_size = self.cursor.offset - self.start_offset
        
        if self.is_segwit:
            # We must calculate the Base Size by rebuilding the tx without the marker, flag, and witness data
            base_size = 4 # version
            
            # Reconstruct legacy inputs length
            base_size += len(self._encode_varint(len(self.inputs)))
            for txin in self.inputs:
                base_size += 32 # txid
                base_size += 4  # vout
                script_sig_bytes = bytes.fromhex(txin['script_sig_hex'])
                base_size += len(self._encode_varint(len(script_sig_bytes)))
                base_size += len(script_sig_bytes)
                base_size += 4 # sequence
                
            # Reconstruct legacy outputs length
            base_size += len(self._encode_varint(len(self.outputs)))
            for txout in self.outputs:
                base_size += 8 # value
                script_pubkey_bytes = bytes.fromhex(txout['script_pubkey_hex'])
                base_size += len(self._encode_varint(len(script_pubkey_bytes)))
                base_size += len(script_pubkey_bytes)
                
            base_size += 4 # locktime
            
            self.weight = (base_size * 4) + (total_size - base_size)
            self.vbytes = (self.weight + 3) // 4
            self.size_bytes = total_size
            
            witness_bytes = total_size - base_size
            self.segwit_savings = {
                "witness_bytes": witness_bytes,
                "non_witness_bytes": base_size,
                "total_bytes": total_size,
                "weight_actual": self.weight,
                "weight_if_legacy": total_size * 4,
                "savings_pct": round(100 * (1 - (self.weight / (total_size * 4))), 2)
            }
        else:
            self.size_bytes = total_size
            self.weight = total_size * 4
            self.vbytes = total_size
            self.segwit_savings = None

        # Calculate TXID (Hash of Base Transaction)
        base_tx_bytes = self._build_base_tx()
        self.txid = double_sha256(base_tx_bytes)[::-1].hex()
        
        # Calculate WTXID (Hash of Full Transaction including Witness)
        if self.is_segwit:
            self.wtxid = double_sha256(self.raw_tx_bytes)[::-1].hex()
        else:
            self.wtxid = None

        # Build Warnings array and flags
        self.rbf_signaling = any(txin.get('sequence', 0xffffffff) < 0xfffffffe for txin in self.inputs)
        self.warnings = []
        if self.rbf_signaling:
            self.warnings.append({"code": "RBF_SIGNALING"})
            
        for out in self.outputs:
            if out.get('value_sats', 0) < 546 and out.get('script_type') != "op_return":
                self.warnings.append({"code": "DUST_OUTPUT"})
                break
                
        for out in self.outputs:
             if out.get('script_type') == "unknown":
                 self.warnings.append({"code": "UNKNOWN_OUTPUT_SCRIPT"})
                 break

        # Build output dictionary
        return {
            "ok": True,
            "network": "mainnet",
            "segwit": self.is_segwit,
            "txid": self.txid,
            "wtxid": self.wtxid,
            "version": self.version,
            "locktime": self.locktime,
            "locktime_type": self.locktime_type,
            "locktime_value": self.locktime,
            "size_bytes": self.size_bytes,
            "weight": self.weight,
            "vbytes": self.vbytes,
            "segwit_savings": self.segwit_savings,
            "rbf_signaling": self.rbf_signaling,
            "vin": self.inputs,
            "vout": self.outputs,
            "warnings": self.warnings
        }

    def _parse_input(self) -> Dict[str, Any]:
        # Previous TXID is little-endian in memory, but displays big-endian
        # We read 32 bytes and reverse them for standard display
        txid_bytes = self.cursor.read_bytes(32)
        vout = self.cursor.read_uint32()
        
        script_len = self.cursor.read_varint()
        script_sig = self.cursor.read_bytes(script_len)
        
        sequence = self.cursor.read_uint32()
        
        # BIP68 Relative Timelock Decoding
        relative_timelock = {"enabled": False}
        if (sequence & 0x80000000) == 0:
            relative_timelock["enabled"] = True
            value = sequence & 0x0000ffff
            if (sequence & 0x00400000) != 0:
                relative_timelock["type"] = "time"
                relative_timelock["value"] = value * 512
            else:
                relative_timelock["type"] = "blocks"
                relative_timelock["value"] = value

        return {
            "txid": txid_bytes[::-1].hex(),
            "vout": vout,
            "script_sig_hex": script_sig.hex(),
            "script_asm": disassemble_script(script_sig.hex()),
            "sequence": sequence,
            "relative_timelock": relative_timelock
        }

    def _parse_output(self) -> Dict[str, Any]:
        amount_sats = self.cursor.read_uint64()
        
        script_len = self.cursor.read_varint()
        script_pubkey = self.cursor.read_bytes(script_len)

        script_type = classify_output_script(script_pubkey.hex())
        
        # Outputs require an index 'n' and script classification
        out_dict = {
            "n": len(self.outputs),
            "value_sats": amount_sats,
            "script_pubkey_hex": script_pubkey.hex(),
            "script_asm": disassemble_script(script_pubkey.hex()),
            "script_type": script_type
        }
        
        if script_type == "op_return":
            payload = parse_op_return_payload(script_pubkey.hex())
            out_dict["op_return_data_hex"] = payload["hex"]
            out_dict["op_return_data_utf8"] = payload["utf8"]
            out_dict["op_return_protocol"] = payload["protocol"]
            
        return out_dict

    def _parse_witness_block(self) -> List[str]:
        item_count = self.cursor.read_varint()
        items = []
        for _ in range(item_count):
            item_len = self.cursor.read_varint()
            item_data = self.cursor.read_bytes(item_len)
            items.append(item_data.hex())
        return items

    def _encode_varint(self, value: int) -> bytes:
        """Helper to compute the byte length of a VarInt for base size calculation."""
        if value < 0xfd:
            return bytes([value])
        elif value <= 0xffff:
            return b'\xfd' + value.to_bytes(2, byteorder='little')
        elif value <= 0xffffffff:
            return b'\xfe' + value.to_bytes(4, byteorder='little')
        else:
            return b'\xff' + value.to_bytes(8, byteorder='little')

    def _build_base_tx(self) -> bytes:
        """Reconstructs the raw byte string of the transaction without witness data for TXID hashing"""
        b = bytearray()
        b += self.version.to_bytes(4, byteorder='little')
        
        b += self._encode_varint(len(self.inputs))
        for txin in self.inputs:
            b += bytes.fromhex(txin['txid'])[::-1]
            b += txin['vout'].to_bytes(4, byteorder='little')
            script = bytes.fromhex(txin['script_sig_hex'])
            b += self._encode_varint(len(script))
            b += script
            b += txin['sequence'].to_bytes(4, byteorder='little')
            
        b += self._encode_varint(len(self.outputs))
        for txout in self.outputs:
            b += txout['value_sats'].to_bytes(8, byteorder='little')
            script = bytes.fromhex(txout['script_pubkey_hex'])
            b += self._encode_varint(len(script))
            b += script
            
        b += self.locktime.to_bytes(4, byteorder='little')
        return bytes(b)
