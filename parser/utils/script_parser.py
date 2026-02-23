import hashlib
import binascii
from typing import List
from .opcodes import get_opcode_name

def hash160(data: bytes) -> bytes:
    """RIPEMD160(SHA256(data))"""
    sha = hashlib.sha256(data).digest()
    h = hashlib.new('ripemd160')
    h.update(sha)
    return h.digest()

def classify_output_script(script_hex: str) -> str:
    """
    Classifies a hex scriptPubKey into one of the required types:
    p2pkh, p2sh, p2wpkh, p2wsh, p2tr, op_return, unknown
    """
    script = bytes.fromhex(script_hex)
    length = len(script)

    if length == 0:
        return "unknown"

    # P2PKH: OP_DUP OP_HASH160 OP_PUSHBYTES_20 <20-byte-hash> OP_EQUALVERIFY OP_CHECKSIG
    # 76 a9 14 <20 bytes> 88 ac
    if length == 25 and script[0] == 0x76 and script[1] == 0xa9 and script[2] == 0x14 and script[23] == 0x88 and script[24] == 0xac:
        return "p2pkh"

    # P2SH: OP_HASH160 OP_PUSHBYTES_20 <20-byte-hash> OP_EQUAL
    # a9 14 <20 bytes> 87
    if length == 23 and script[0] == 0xa9 and script[1] == 0x14 and script[22] == 0x87:
        return "p2sh"

    # P2WPKH: OP_0 OP_PUSHBYTES_20 <20-byte-hash>
    # 00 14 <20 bytes>
    if length == 22 and script[0] == 0x00 and script[1] == 0x14:
        return "p2wpkh"

    # P2WSH: OP_0 OP_PUSHBYTES_32 <32-byte-hash>
    # 00 20 <32 bytes>
    if length == 34 and script[0] == 0x00 and script[1] == 0x20:
        return "p2wsh"

    # P2TR: OP_1 OP_PUSHBYTES_32 <32-byte-key>
    # 51 20 <32 bytes>
    if length == 34 and script[0] == 0x51 and script[1] == 0x20:
        return "p2tr"

    if script[0] == 0x6a:
        return "op_return"

    return "unknown"

def classify_input_script(script_sig_hex: str, witness: List[str]) -> str:
    script_sig = bytes.fromhex(script_sig_hex) if script_sig_hex else b""
    sig_len = len(script_sig)
    wit_len = len(witness)

    # --- Nested SegWit (non-empty scriptSig + witness): must check first ---
    # P2SH-P2WPKH: scriptSig = 0x16 0x00 0x14 <20-byte-hash>
    if script_sig_hex.startswith("160014") and sig_len == 23 and wit_len >= 1:
        return "p2sh-p2wpkh"
    # P2SH-P2WSH: scriptSig = 0x22 0x00 0x20 <32-byte-hash>
    if script_sig_hex.startswith("220020") and sig_len == 35 and wit_len >= 1:
        return "p2sh-p2wsh"

    # --- Native SegWit (empty scriptSig + witness) ---
    if sig_len == 0 and wit_len >= 1:
        # Taproot keypath: exactly 1 witness item (Schnorr sig: 64 or 65 bytes)
        if wit_len == 1:
            return "p2tr_keypath"

        # Taproot scriptpath: last item is control block with leaf version 0xC0 (mask off parity)
        last = witness[-1]
        if last and len(last) >= 2:
            try:
                control_byte = int(last[:2], 16)
                if (control_byte & 0xFE) == 0xC0:
                    return "p2tr_scriptpath"
            except ValueError:
                pass

        # P2WPKH: exactly 2 items (sig + 33-byte compressed pubkey)
        if wit_len == 2:
            try:
                if len(bytes.fromhex(witness[1])) == 33:
                    return "p2wpkh"
            except (ValueError, Exception):
                pass

        # P2WSH: 1+ witness items (last item is witnessScript)
        return "p2wsh"

    # --- Legacy (non-empty scriptSig, no witness) ---
    if sig_len > 0 and wit_len == 0:
        return "p2pkh"

    return "unknown"

def disassemble_script(script_hex: str) -> str:
    if not script_hex:
        return ""
    script = bytes.fromhex(script_hex)
    i = 0
    asm = []
    while i < len(script):
        opcode = script[i]
        i += 1
        name = get_opcode_name(opcode)
        if 0x01 <= opcode <= 0x4e:
            # Data push
            if opcode <= 0x4b:
                push_len = opcode
            elif opcode == 0x4c: # PUSHDATA1
                if i >= len(script): break
                push_len = script[i]
                i += 1
            elif opcode == 0x4d: # PUSHDATA2
                if i + 1 >= len(script): break
                push_len = int.from_bytes(script[i:i+2], 'little')
                i += 2
            elif opcode == 0x4e: # PUSHDATA4
                if i + 3 >= len(script): break
                push_len = int.from_bytes(script[i:i+4], 'little')
                i += 4
                
            data = script[i:i+push_len]
            asm.append(f"{name} {data.hex()}")
            i += push_len
        else:
            asm.append(name)
            
    return " ".join(asm)

def parse_op_return_payload(script_hex: str) -> dict:
    script = bytes.fromhex(script_hex)
    if not script or script[0] != 0x6a:
        return {"hex": "", "utf8": None, "protocol": "unknown"}
        
    # Extract all pushed data after OP_RETURN
    payload_bytes = bytearray()
    i = 1 # Skip OP_RETURN
    while i < len(script):
        opcode = script[i]
        i += 1
        if 0x01 <= opcode <= 0x4e:
            if opcode <= 0x4b:
                push_len = opcode
            elif opcode == 0x4c:
                if i >= len(script): break
                push_len = script[i]
                i += 1
            elif opcode == 0x4d:
                if i + 1 >= len(script): break
                push_len = int.from_bytes(script[i:i+2], 'little')
                i += 2
            elif opcode == 0x4e:
                if i + 3 >= len(script): break
                push_len = int.from_bytes(script[i:i+4], 'little')
                i += 4
            
            payload_bytes.extend(script[i:i+push_len])
            i += push_len
        else:
            # For this challenge, we concatenate all pushes. If it's a non-push, just continue
            pass
            
    payload_hex = payload_bytes.hex()
    
    # Try UTF-8 decoding
    utf8_str = None
    try:
        utf8_str = payload_bytes.decode('utf-8')
    except UnicodeDecodeError:
        pass
        
    # Detect protocol
    protocol = "unknown"
    if payload_hex.startswith("6f6d6e69"):
        protocol = "omni"
    elif payload_hex.startswith("0109f91102"):
        protocol = "opentimestamps"
        
    return {
        "hex": payload_hex,
        "utf8": utf8_str,
        "protocol": protocol
    }
