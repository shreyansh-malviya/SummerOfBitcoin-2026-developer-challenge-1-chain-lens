import sys
import json
import os
from parser.transaction import TransactionParser
from parser.block import BlockParser
from parser.utils.address import address_from_script

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": {"code": "INVALID_ARGS", "message": "Missing arguments"}}))
        sys.exit(1)

    if sys.argv[1] == "--block":
        if len(sys.argv) < 3:
            print(json.dumps({"ok": False, "error": {"code": "INVALID_ARGS", "message": "--block requires at least a blk file"}}))
            sys.exit(1)
        blk_file = sys.argv[2]
        rev_file = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] != 'null' else None
        xor_file = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] != 'null' else None
        limit = None
        for arg in sys.argv:
            if arg.startswith('--limit='):
                try:
                    limit = int(arg.split('=')[1])
                except ValueError:
                    pass

        try:
            parser = BlockParser(blk_file, rev_file, xor_file)
            parsed_hashes = parser.parse_all(limit=limit)
            
            if parsed_hashes:
                out_path = f"out/{parsed_hashes[0]}.json"
                with open(out_path, "r") as f:
                    print(f.read())
                sys.exit(0)
            else:
                print(json.dumps({"ok": False, "error": {"code": "PARSE_ERROR", "message": "No valid blocks found to parse"}}))
                sys.exit(1)
        except Exception as e:
            print(json.dumps({"ok": False, "error": {"code": "PARSE_ERROR", "message": str(e)}}))
            sys.exit(1)

    fixture_path = sys.argv[1]
    if not os.path.exists(fixture_path):
        print(json.dumps({"ok": False, "error": {"code": "FILE_NOT_FOUND", "message": "Fixture not found"}}))
        sys.exit(1)

    with open(fixture_path, 'r') as f:
        data = json.load(f)

    # Note: Single-tx fixture format
    raw_tx = data.get("raw_tx")
    prevouts = data.get("prevouts", [])
    
    if not raw_tx:
        print(json.dumps({"ok": False, "error": {"code": "INVALID_FIXTURE", "message": "No raw_tx in fixture"}}))
        sys.exit(1)

    try:
        tx_parser = TransactionParser(raw_tx)
        result = tx_parser.parse()
        
        # Calculate Fees = Total Input - Total Output
        total_input_sats = 0
        for txin in result['vin']:
            # Find the matching prevout from the fixture
            matched_prevout = None
            for p in prevouts:
                if p['txid'] == txin['txid'] and p['vout'] == txin['vout']:
                    matched_prevout = p
                    break
            
            if not matched_prevout:
                print(json.dumps({"ok": False, "error": {"code": "MISSING_PREVOUT", "message": f"Prevout not found for {txin['txid']}:{txin['vout']}"}}))
                sys.exit(1)
                
            txin['prevout'] = {
                "value_sats": matched_prevout['value_sats'],
                "script_pubkey_hex": matched_prevout['script_pubkey_hex']
            }
            # Add address derivation from the prevout scriptPubKey
            txin['address'] = address_from_script(matched_prevout['script_pubkey_hex'])
            total_input_sats += matched_prevout['value_sats']
            
        total_output_sats = sum(out['value_sats'] for out in result['vout'])
        fee_sats = total_input_sats - total_output_sats
        
        # Check High Fee Warning
        if fee_sats > 1000000 or (fee_sats / result['vbytes']) > 200:
            result['warnings'].append({"code": "HIGH_FEE"})
            
        result['total_input_sats'] = total_input_sats
        result['total_output_sats'] = total_output_sats
        result['fee_sats'] = fee_sats
        result['fee_rate_sat_vb'] = round(fee_sats / result['vbytes'], 2)
        
        # Derive output addresses from scriptPubKey
        for out in result['vout']:
            out['address'] = address_from_script(out['script_pubkey_hex'])
            
        # Ensure out directory exists
        os.makedirs("out", exist_ok=True)
        out_path = f"out/{result['txid']}.json"
        
        out_json = json.dumps(result, indent=2)
        
        with open(out_path, 'w') as f:
            f.write(out_json)
            
        # Print to stdout
        print(out_json)
        sys.exit(0)

    except Exception as e:
        print(json.dumps({"ok": False, "error": {"code": "PARSE_ERROR", "message": str(e)}}))
        sys.exit(1)

if __name__ == "__main__":
    main()
