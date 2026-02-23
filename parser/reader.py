import struct
from typing import Tuple

class ByteCursor:
    """
    A robust byte reader for parsing Bitcoin transactions and blocks.
    Tracks its internal offset to sequentially consume a byte string or bytearray.
    """
    def __init__(self, data: bytes, offset: int = 0):
        self.data = data
        self.offset = offset
        self.length = len(data)

    def is_eof(self) -> bool:
        return self.offset >= self.length

    def read_bytes(self, num_bytes: int) -> bytes:
        if self.offset + num_bytes > self.length:
            raise ValueError(f"Attempted to read {num_bytes} bytes beyond end of data (offset {self.offset}, len {self.length})")
        result = self.data[self.offset : self.offset + num_bytes]
        self.offset += num_bytes
        return result

    def peek_bytes(self, num_bytes: int) -> bytes:
        if self.offset + num_bytes > self.length:
            raise ValueError(f"Attempted to peek {num_bytes} bytes beyond end of data")
        return self.data[self.offset : self.offset + num_bytes]

    def read_uint8(self) -> int:
        return struct.unpack("<B", self.read_bytes(1))[0]

    def read_uint16(self) -> int:
        return struct.unpack("<H", self.read_bytes(2))[0]

    def read_uint32(self) -> int:
        return struct.unpack("<I", self.read_bytes(4))[0]

    def read_uint64(self) -> int:
        return struct.unpack("<Q", self.read_bytes(8))[0]

    def read_varint(self) -> int:
        """
        Reads a variable-length integer (VarInt/CompactSize) according to the Bitcoin protocol.
        """
        first_byte = self.read_uint8()
        if first_byte < 0xfd:
            return first_byte
        elif first_byte == 0xfd:
            return self.read_uint16()
        elif first_byte == 0xfe:
            return self.read_uint32()
        elif first_byte == 0xff:
            return self.read_uint64()
        else:
            raise ValueError(f"Invalid VarInt prefix: 0x{first_byte:02x}")
            
    def read_base128_varint(self) -> int:
        """
        Reads a Base-128 encoded Variable Length Integer (CVarInt/CompactSize) 
        used by Bitcoin Core in Block Undo records (rev*.dat files) and LevelDB.
        """
        n = 0
        while True:
            chData = self.read_uint8()
            n = (n << 7) | (chData & 0x7F)
            if (chData & 0x80):
                n += 1
            else:
                return n

    def get_remaining(self) -> bytes:
        """Returns all remaining bytes without advancing the cursor."""
        return self.data[self.offset:]
