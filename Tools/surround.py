"""Generate a WAVE_FORMAT_EXTENSIBLE 5.1 speaker identification track."""
import math
from pathlib import Path
import struct
import uuid

rate = 24000
channels = 6
pcm = uuid.UUID('00000001-0000-0010-8000-00aa00389b71')
fmt = struct.pack('<HHIIHHHHI', 0xfffe, channels, rate, rate*12, 12, 16, 22, 16, 0x3f) + pcm.bytes_le
samples = bytearray(12*rate*channels)
for channel, frequency in enumerate([440, 523, 659, 85, 784, 880]):
    for i in range(rate):
        t = i/rate
        envelope = max(0, min(1, (t-.1)*40, (.85-t)*10))
        value = round(4500*envelope*math.sin(2*math.pi*frequency*t))
        struct.pack_into('<h',samples,12*(channel*rate+i)+2*channel,value)

body = b'WAVEfmt ' + struct.pack('<I',len(fmt)) + fmt + b'data' + struct.pack('<I',len(samples)) + samples
Path('Sync/Web/surround.wav').write_bytes(b'RIFF'+struct.pack('<I',len(body))+body)
