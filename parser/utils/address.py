"""
Pure-Python Bitcoin address encoder.
Supports: Base58Check (P2PKH / P2SH), Bech32 (P2WPKH / P2WSH), Bech32m (P2TR).
No external dependencies.
"""
import hashlib
import struct

# ---------------------------------------------------------------------------
# Base58Check
# ---------------------------------------------------------------------------
_B58_ALPHABET = b"123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def _b58encode(data: bytes) -> str:
    """Encode bytes to Base58 string (no checksum). Handles leading zero bytes."""
    # Count leading zero bytes
    count = 0
    for byte in data:
        if byte == 0:
            count += 1
        else:
            break
    # Convert to integer
    num = int.from_bytes(data, "big")
    chars = []
    while num > 0:
        num, rem = divmod(num, 58)
        chars.append(_B58_ALPHABET[rem:rem+1])
    # Leading '1's for zero bytes + reversed chars
    result = b"1" * count + b"".join(reversed(chars))
    return result.decode("ascii")


def _dsha256(data: bytes) -> bytes:
    return hashlib.sha256(hashlib.sha256(data).digest()).digest()


def base58check_encode(version: int, payload: bytes) -> str:
    raw = bytes([version]) + payload
    checksum = _dsha256(raw)[:4]
    return _b58encode(raw + checksum)


def p2pkh_address(hash160: bytes) -> str:
    """Mainnet P2PKH address (version byte 0x00)."""
    return base58check_encode(0x00, hash160)


def p2sh_address(hash160: bytes) -> str:
    """Mainnet P2SH address (version byte 0x05)."""
    return base58check_encode(0x05, hash160)


# ---------------------------------------------------------------------------
# Bech32 / Bech32m
# ---------------------------------------------------------------------------
_BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"
_BECH32_GENERATOR = [0x3B6A57B2, 0x26508E6D, 0x1EA119FA, 0x3D4233DD, 0x2A1462B3]


def _bech32_polymod(values):
    chk = 1
    for v in values:
        b = chk >> 25
        chk = ((chk & 0x1FFFFFF) << 5) ^ v
        for i in range(5):
            chk ^= _BECH32_GENERATOR[i] if ((b >> i) & 1) else 0
    return chk


def _bech32_hrp_expand(hrp: str):
    return [ord(x) >> 5 for x in hrp] + [0] + [ord(x) & 31 for x in hrp]


def _bech32_create_checksum(hrp: str, data: list, bech32m: bool) -> list:
    const = 0x2BC830A3 if bech32m else 1
    values = _bech32_hrp_expand(hrp) + data
    polymod = _bech32_polymod(values + [0, 0, 0, 0, 0, 0]) ^ const
    return [(polymod >> (5 * (5 - i))) & 31 for i in range(6)]


def _convertbits(data, frombits, tobits, pad=True):
    acc, bits, ret, maxv = 0, 0, [], (1 << tobits) - 1
    for value in data:
        acc = ((acc << frombits) | value) & ((1 << (frombits + tobits)) - 1)
        bits += frombits
        while bits >= tobits:
            bits -= tobits
            ret.append((acc >> bits) & maxv)
    if pad:
        if bits:
            ret.append((acc << (tobits - bits)) & maxv)
    elif bits >= frombits or ((acc << (tobits - bits)) & maxv):
        return None
    return ret


def _bech32_encode(hrp: str, witver: int, witprog: bytes, bech32m: bool) -> str:
    data = [witver] + _convertbits(witprog, 8, 5)
    checksum = _bech32_create_checksum(hrp, data, bech32m)
    return hrp + "1" + "".join(_BECH32_CHARSET[d] for d in data + checksum)


def p2wpkh_address(hash160: bytes, hrp: str = "bc") -> str:
    """Native SegWit P2WPKH (bc1q...) - witness version 0."""
    return _bech32_encode(hrp, 0, hash160, bech32m=False)


def p2wsh_address(hash256: bytes, hrp: str = "bc") -> str:
    """Native SegWit P2WSH (bc1q...) - witness version 0."""
    return _bech32_encode(hrp, 0, hash256, bech32m=False)


def p2tr_address(x_only_pubkey: bytes, hrp: str = "bc") -> str:
    """Taproot P2TR (bc1p...) - witness version 1, Bech32m."""
    return _bech32_encode(hrp, 1, x_only_pubkey, bech32m=True)


def address_from_script(script_hex: str) -> str | None:
    """
    Derive the mainnet Bitcoin address from a scriptPubKey hex string.
    Returns None for unknown/unrecognized scripts (e.g. OP_RETURN).
    """
    try:
        script = bytes.fromhex(script_hex)
    except Exception:
        return None

    length = len(script)

    # P2PKH: 76 a9 14 <20 bytes> 88 ac
    if length == 25 and script[0] == 0x76 and script[1] == 0xa9 and script[2] == 0x14 and script[23] == 0x88 and script[24] == 0xac:
        return p2pkh_address(script[3:23])

    # P2SH: a9 14 <20 bytes> 87
    if length == 23 and script[0] == 0xa9 and script[1] == 0x14 and script[22] == 0x87:
        return p2sh_address(script[2:22])

    # P2WPKH: 00 14 <20 bytes>
    if length == 22 and script[0] == 0x00 and script[1] == 0x14:
        return p2wpkh_address(script[2:22])

    # P2WSH: 00 20 <32 bytes>
    if length == 34 and script[0] == 0x00 and script[1] == 0x20:
        return p2wsh_address(script[2:34])

    # P2TR: 51 20 <32 bytes>
    if length == 34 and script[0] == 0x51 and script[1] == 0x20:
        return p2tr_address(script[2:34])

    # P2PK (uncompressed): 41 <65 bytes> ac  -> hash and make P2PKH
    if length == 67 and script[0] == 0x41 and script[66] == 0xac:
        h = hashlib.new("ripemd160", hashlib.sha256(script[1:66]).digest()).digest()
        return p2pkh_address(h)

    # P2PK (compressed): 21 <33 bytes> ac
    if length == 35 and script[0] == 0x21 and script[34] == 0xac:
        h = hashlib.new("ripemd160", hashlib.sha256(script[1:34]).digest()).digest()
        return p2pkh_address(h)

    return None
