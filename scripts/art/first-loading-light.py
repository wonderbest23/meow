"""
첫 로딩 그림(public/loading/light.webp)을 만든다 — 위에서 내려다본 블랙홀: 가운데 그림자 · 그 둘레의 가는 빛 고리 · 도는 빛의 원반.
한가운데가 정확히 회전 중심이고 네 귀퉁이가 바탕색(#030308)이라, 그림째 돌려도 이음매가 없다. 색 순서는 첫 화면의 NASA 블랙홀과 같다(푸른 흰 → 회백 → 어두운 호박).
numpy 만 쓴다(이 Mac 에서는 Blender 에 든 파이썬):
  /Applications/Blender.app/Contents/Resources/5.3/python/bin/python3.13 -I scripts/art/first-loading-light.py out.png
  cwebp -q 60 out.png -o public/loading/light.webp
"""
import struct, sys, zlib
import numpy as np

SIZE, SS = 1200, 2           # 화면에서는 660px — 두 배 가까운 화소라 휴대폰에서도 뭉개지지 않는다
SHADOW, INNER = .232, .252   # 그림자 · 원반 안쪽 가장자리(반지름, 그림 반 폭이 1)
BG = np.array([3, 3, 8]) / 255


def blur(a, sy, sx):
    fy, fx = np.fft.fftfreq(a.shape[0])[:, None], np.fft.rfftfreq(a.shape[1])[None]
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * np.pi ** 2 * ((fy * sy) ** 2 + (fx * sx) ** 2)), a.shape).astype(np.float32)


def streaks(rows, cols, sy, sx, seed, u, angle):
    """각도로 길게 늘인 잡음을 원반 위에 감는다"""
    g = blur(np.random.default_rng(seed).standard_normal((rows, cols)).astype(np.float32), sy, sx)
    g /= g.std()
    r, t = u * (rows - 1), (angle % (2 * np.pi)) / (2 * np.pi) * cols
    r0, t0 = np.floor(r).astype(int), np.floor(t).astype(int)
    fr, ft = r - r0, t - t0
    r1, t1, t0 = np.minimum(r0 + 1, rows - 1), (t0 + 1) % cols, t0 % cols
    return g[r0, t0] * (1 - fr) * (1 - ft) + g[r1, t0] * fr * (1 - ft) + g[r0, t1] * (1 - fr) * ft + g[r1, t1] * fr * ft


def smooth(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


n = SIZE * SS
y, x = np.mgrid[0:n, 0:n].astype(np.float32)
c = (n - 1) / 2
x, y = (x - c) / c, (y - c) / c
r, th = np.hypot(x, y), np.arctan2(y, x)
u = np.clip((r - INNER) / (1 - INNER), 0, 1)
wound = th + 3 * np.log(np.maximum(r, .05) / INNER)   # 바깥일수록 뒤처진다
texture = np.clip(1 + .20 * streaks(900, 1440, 1.3, 46, 1, u, wound) + .22 * streaks(420, 720, 2.2, 30, 2, u, wound + .7) + .34 * streaks(120, 360, 3.5, 26, 3, u, wound + 2.1), .10, 3)

# 도는 것이 보이는 까닭 — 빛의 머리는 밝고, 한 바퀴에 걸쳐 꼬리가 옅어진다. 머리는 나선을 따라 부드럽게 시작한다
turn = ((np.pi / 2 - th - 1.9 * u) / (2 * np.pi)) % 1
tail = np.where(turn < .13, smooth(turn / .13), ((1 - turn) / .87) ** 1.55)
floor = .10 + .22 * np.clip(u / .45, 0, 1)
disc = (np.exp(-u * 6.6) * np.clip((r - INNER) / .010, 0, 1) + .034 * np.exp(-((u - .30) / .24) ** 2)) * smooth((1 - r) / .62) * texture * (floor + (1 - floor) * tail)

at = [0, .05, .14, .32, .60, 1.0, 1.4]
color = np.stack([np.interp(np.clip(disc * 1.25, 0, 1.4), at, v) for v in ([0, .105, .225, .41, .68, .93, 1], [0, .060, .155, .425, .76, .97, 1], [0, .040, .145, .52, .90, 1, 1])], -1)
ring = np.exp(-((r - SHADOW) / .0032) ** 2) * 1.15 * (.30 + .70 * tail) + np.exp(-np.abs(r - SHADOW) / .03) * .16 * tail * (r > SHADOW - .004)
color = 1 - (1 - np.clip(color, 0, 1)) * (1 - np.clip(ring[..., None] * np.array([.93, .96, 1]), 0, 1))
color = np.where((r < SHADOW - .006)[..., None], 0, color)
halo = np.stack([blur(color[..., i], SIZE / 45, SIZE / 45) for i in range(3)], -1)
color = 1 - (1 - color) * (1 - np.clip(halo * .42 * (r > SHADOW - .01)[..., None], 0, 1))
color = color.reshape(SIZE, SS, SIZE, SS, 3).mean((1, 3))
image = (np.clip(1 - (1 - color) * (1 - BG), 0, 1) * 255 + .5).astype("uint8")

chunk = lambda name, data: struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))
with open(sys.argv[1], "wb") as out:
    out.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(b"\0" + row.tobytes() for row in image), 6)) + chunk(b"IEND", b""))
