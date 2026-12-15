"""Draw Lantern Point on an indexed 128x96 grid. Run via build_examples.py."""
from pathlib import Path
from random import Random

W, H = 128, 96


def generate():
    rng = Random(714)
    pixels = bytearray(W * H)
    colors = []

    def gradient(n, start, end):
        a, b = bytes.fromhex(start), bytes.fromhex(end)
        for i in range(n):
            colors.append(bytes((x * (n-1-i) + y * i) // (n-1) for x, y in zip(a, b)))

    # Night, haze, sea, reflected light and two cones of gold light.
    gradient(32, "0b1031", "38459b")
    gradient(24, "454da8", "ed8294")
    gradient(24, "2864a4", "08102d")
    gradient(16, "17346b", "51dbe6")
    gradient(32, "3d4181", "ffcc70")
    gradient(32, "293572", "b19089")
    gradient(32, "783357", "ff9964")
    gradient(32, "181936", "7175af")
    colors.extend(bytes.fromhex(c) for c in """
        090e25 131a37 1e2856 33427a 5262a5 888cca b3cced f2fbff
        5f243c a52b44 de4342 fa7351 ffc395 ffe092 fff2bc fffff0
        0f2149 21458a 2577b4 5fc9eb e8ab9d ff7b50 e85352 642c4b
        462853 995776 996045 ffa641 ffc35e ffee78 fff5ab ffffff
    """.split())
    assert len(set(colors)) == len(colors) == 256

    def put(x, y, c):
        if 0 <= x < W and 0 <= y < H:
            pixels[y * W + x] = c

    def rect(x, y, w, h, c):
        for j in range(y, y+h):
            for i in range(x, x+w):
                put(i, j, c)

    def line(x, y, a, b, c):
        n = max(abs(a-x), abs(b-y), 1)
        for i in range(n+1):
            put(x + round((a-x)*i/n), y + round((b-y)*i/n), c)

    for y in range(56):
        rect(0, y, W, 1, y)
    for _ in range(107):
        x, y = rng.randrange(W), rng.randrange(40)
        put(x, y, rng.choice([229, 229, 230, 231, 243]))
    for x, y in [(10, 14), (38, 8), (77, 15), (118, 26), (24, 31)]:
        rect(x-1, y, 3, 1, 230)
        rect(x, y-1, 1, 3, 230)
        put(x, y, 255)
    for y in range(5, 26):
        for x in range(88, 109):
            d = (x-98)**2 + (y-15)**2
            if d < 65 and (x-101)**2 + (y-12)**2 > 44:
                put(x, y, 238 if d > 50 else 239)

    for x, y, w in [(0,36,19), (30,41,16), (87,38,23), (8,46,29), (116,32,19)]:
        for _ in range(10):
            j = rng.randrange(4)
            rect(x+rng.randrange(w)-6, y+j, rng.randrange(4, 14), 1, 210+j*2)
        rect(x-2, y+4, w, 1, 249)

    for x in range(W):
        dx = abs(x-64)
        for y in range(42):
            dy = abs(y-24)
            if dy < 2 + dx/5:
                put(x, y, 98 + max(0, 29 - dx//2 - dy) if x < 64 else 128 + max(0, 31-dx//2-dy))
            if dx*dx + dy*dy < 112:
                put(x, y, 127 - (dx*dx+dy*dy)//6)

    # Distant headlands and houses
    for x in range(W):
        h = max(1, 13 - abs(x-9)//2, 10 - abs(x-31)//2, 15 - abs(x-120)//2)
        rect(x, 56-h+rng.randrange(3), 1, h, 209)
        h = max(1, 10-x//2, 9-abs(x-22)//2, 8-abs(x-110)//3) + rng.randrange(3)
        rect(x, 56-h, 1, h, 226)
        if rng.random() < 0.48:
            put(x, 55-rng.randrange(h), rng.choice([235, 236, 237, 229]))
    for y in range(56,H):
        rect(0, y, W, 1, 56 + (y-56)*23//39)
        for _ in range(15):
            rect(rng.randrange(W), y, rng.randrange(1, 10), 1,
                 rng.choice([240, 241, rng.randrange(80, 91)]))
        for x, col in [(14, 181), (64, 236), (99, 93), (115, 184)]:
            if rng.random() < 0.77:
                rect(x+rng.randrange(-5, 4), y, rng.randrange(1, 7), 1, col)
    # Breakwater with rough foreground rocks
    for x in range(34, 87):
        height = max(1, 10-abs(x-62)//3) + rng.randrange(3)
        rect(x, 66-height, 1, height+rng.randrange(4), 224)
        rect(x, 66-height, 1, rng.randrange(1, 4), rng.choice([227,226,228]))
    for _ in range(45):
        rect(rng.randrange(38, 82),rng.randrange(63,70),rng.randrange(2,7),1, rng.choice([225,224,226]))
    # Tower and gallery
    for y in range(29, 61):
        r = 3+(y-28)//8
        red = 35 <= y < 42 or 49 <= y < 56
        edge, shade, body, rim = (232,233,234,235) if red else (226,228,230,239)
        rect(64-r,y,r*2+1,1,edge)
        rect(65-r,y,r*2-1,1,shade)
        rect(65-r,y,r,1,body)
        rect(65-r,y,2,1,rim)
    for y in [32, 44, 53, 57]:
        rect(63,y,2,3,225)
        put(63,y,252)
    rect(56,60,17,2,225)
    rect(58, 27, 13, 3, 224)
    rect(57, 26, 15, 1, 225)
    rect(59, 21, 11, 6, 232)
    rect(60, 21, 9, 6, 251)
    rect(61, 21, 6, 6, 253)
    rect(62, 22, 4, 4, 255)
    for x in [57, 59, 69, 71]:
        rect(x, 24, 1, 4, 224)
    for y in range(6):
        rect(64-y,15+y,2*y+1,1,232)
        rect(64-y,15+y,y+1,1,235)
    rect(57,20,15,1,224)
    rect(64,11,1,5,225)
    put(64,11,252)
    # Keeper's cottage
    rect(44,54,14,8,226)
    rect(44,55,10,6,250)
    for y in range(5):
        rect(47-y,50+y,9+y*2,1,233 if y==4 else 234)
    for x in (45,49,54):
        rect(x,56,2,3,253)

    # Fishing boat, its string lights, and its wake
    for i in range(14):
        rect(98+rng.randrange(-5,8),70+i,rng.randrange(1,8),1,rng.choice([236,251,253,235]))
    rect(102,46,1,21,224)
    rect(103,47,5,2,235)
    line(89,63,102,50,225)
    line(102,50,116,63,225)
    for i in range(1,14,3):
        put(102-i,50+i,253)
        put(102+i,50+i,238)
    rect(96,57,11,7,225)
    rect(95,57,13,1,235)
    rect(96,59,10,4,251)
    for x in [97,100,103]:
        rect(x,59,2,3,238)
    for i in range(7):
        rect(86+i,63+i,32-2*i,1,[236,234,233,226,225,224,224][i])
    for x in [93, 98, 103, 108]:
        put(x,66,252)
    rect(89,70,25,1,242)
    rect(95,71,14,1,237)
    # Shoreline foam and sea glints
    for x,y in [(3,65), (125,64), (62,64), (12,81), (23,73), (78,84), (38,90)]:
        rect(x-3,y,6,1,228 if x == 62 else (241 if x == 3 else 243))
    assert len({pixels[y*W+x] for x,y in [(127,64),(0,65),(63,64)]}) == 3

    Path("programs/palette.bin").write_bytes(b"".join(colors))
    Path("programs/harbor.bin").write_bytes(pixels)
    lines = [", ".join(map(str, pixels[i:i+16])) for i in range(0, len(pixels), 16)]
    Path("firmware/harbor.inc").write_text(
        "// Generated by scripts/harbor.py\nstatic const uint8_t harbor[WIDTH * HEIGHT] = {\n    "
        + ",\n    ".join(lines) + ",\n};\n", encoding="ascii", newline="\n")
