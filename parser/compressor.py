from .reader import ByteCursor

# secp256k1 prime
P = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F

def mod_sqrt(a: int, p: int) -> int:
    """Tonelli-Shanks / Euler algorithm for mod sqrt. For secp256k1 p % 4 == 3, so root is a^((p+1)/4) mod p"""
    return pow(a, (p + 1) // 4, p)

def decompress_amount(x: int) -> int:
    """Bitcoin Core's DecompressAmount algorithm"""
    if x == 0:
        return 0
    x -= 1
    e = x % 10
    x //= 10
    n = 0
    if e < 9:
        d = (x % 9) + 1
        x //= 9
        n = x * 10 + d
    else:
        n = x + 1
    
    while e > 0:
        n *= 10
        e -= 1
    return n

def decompress_script(cursor: ByteCursor) -> bytes:
    """
    Decodes a CompressedScript from the given ByteCursor.
    Returns the raw script bytes.
    """
    nSize = cursor.read_base128_varint()
    
    if nSize == 0:
        # P2PKH
        hash160 = cursor.read_bytes(20)
        return bytes([0x76, 0xa9, 0x14]) + hash160 + bytes([0x88, 0xac])
        
    elif nSize == 1:
        # P2SH
        hash160 = cursor.read_bytes(20)
        return bytes([0xa9, 0x14]) + hash160 + bytes([0x87])
        
    elif nSize in (2, 3):
        # Compressed P2PK (script size 35 bytes)
        # OP_PUSHBYTES_33 <1-byte-prefix> <32-byte-X> OP_CHECKSIG
        pubkey_data = bytes([nSize]) + cursor.read_bytes(32)
        return bytes([0x21]) + pubkey_data + bytes([0xac])
        
    elif nSize in (4, 5):
        # Uncompressed P2PK (script size 67 bytes)
        # The stored data is the 32-byte X coordinate
        # The prefix is nSize - 2 (so 2 or 3 implies even/odd Y)
        prefix = nSize - 2
        x_bytes = cursor.read_bytes(32)
        x = int.from_bytes(x_bytes, 'big')
        
        # y^2 = x^3 + 7
        y_sq = (pow(x, 3, P) + 7) % P
        y = mod_sqrt(y_sq, P)
        
        if (y % 2) != (prefix % 2):
            y = P - y
            
        pubkey_data = bytes([0x04]) + x_bytes + y.to_bytes(32, 'big')
        return bytes([0x41]) + pubkey_data + bytes([0xac])
        
    else:
        # Raw script
        actual_size = nSize - 6
        return cursor.read_bytes(actual_size)
