from PIL import Image, ImageDraw, ImageFont
import os

OUT = r"E:\Video\dsh-context-mode\docs\assets"
F = r"C:\Windows\Fonts"
def font(name, size): return ImageFont.truetype(os.path.join(F, name), size)
SANS   = lambda s: font("segoeui.ttf", s)
SANSB  = lambda s: font("segoeuib.ttf", s)
MONO   = lambda s: font("consola.ttf", s)
MONOB  = lambda s: font("consolab.ttf", s)

BG      = (255, 255, 255)
CARD    = (244, 246, 251)
BORDER  = (215, 220, 229)
INK     = (20, 24, 31)
BODY    = (58, 66, 80)
MUTE    = (120, 130, 145)
BLUE    = (37, 99, 235)
GREEN   = (22, 163, 74)
RED     = (220, 38, 38)
AMBER   = (217, 119, 6)
CODEBG  = (15, 23, 42)
CODEFG  = (226, 232, 240)

def card(d, box, fill=CARD, outline=BORDER, r=18, w=2):
    d.rounded_rectangle(box, radius=r, fill=fill, outline=outline, width=w)

def text(d, xy, s, f, fill=INK, anchor="la"):
    d.text(xy, s, font=f, fill=fill, anchor=anchor)

def arrow_down(d, x, y0, y1, color=BLUE, w=4, head=12):
    d.line([(x, y0), (x, y1-head)], fill=color, width=w)
    d.polygon([(x-head, y1-head), (x+head, y1-head), (x, y1)], fill=color)

def wrap(d, s, f, maxw):
    words, lines, cur = s.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if d.textlength(t, font=f) <= maxw: cur = t
        else:
            if cur: lines.append(cur)
            cur = w
    if cur: lines.append(cur)
    return lines

# ---------------- Image 1: how it works ----------------
W, H = 1200, 1040
im = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(im)
text(d, (60, 46), "How dsh-context-mode-pure works", SANSB(40), INK)
text(d, (60, 100), "Large tool output stays out of the conversation — and stays searchable.", SANS(23), MUTE)

steps = [
    ("1", "A tool runs", "pwsh · bash · read · grep · web_fetch", None),
    ("2", "The full result is stored on disk", "context-mode keeps it in its own index under ~/.dsh/context-mode", None),
    ("3", "The conversation sees only one line", None, 'Cut, 43092 B. Call ctx_search({queries:[…], source:"s1"}) …'),
    ("4", "Later, the model fetches just what it needs", 'ctx_search(query) returns only the matching lines, not the whole dump', None),
]
x0, x1 = 60, 1140
y = 158
heights = [104, 104, 128, 104]
for (num, title, desc, code), hh in zip(steps, heights):
    card(d, (x0, y, x1, y+hh))
    # number badge
    cx, cy = x0+46, y+hh//2
    d.ellipse((cx-26, cy-26, cx+26, cy+26), fill=BLUE)
    text(d, (cx, cy+1), num, SANSB(28), (255,255,255), anchor="mm")
    tx = x0+96
    text(d, (tx, y+22), title, SANSB(26), INK)
    if desc:
        text(d, (tx, y+62), desc, SANS(21), BODY)
    if code:
        card(d, (tx, y+58, x1-24, y+hh-16), fill=CODEBG, outline=CODEBG, r=10, w=0)
        text(d, (tx+16, y+78), code, MONO(19), CODEFG)
    y += hh
    if num != "4":
        arrow_down(d, W//2, y+6, y+40); y += 52

# two note chips
chip_y = y+18
card(d, (60, chip_y, 585, chip_y+92), fill=(236,253,245), outline=(167,243,208), r=14)
text(d, (84, chip_y+18), "Small results pass through unchanged", SANSB(21), GREEN)
text(d, (84, chip_y+52), "Nothing under the threshold is touched.", SANS(19), BODY)
card(d, (615, chip_y, 1140, chip_y+92), fill=(254,242,242), outline=(254,202,202), r=14)
text(d, (639, chip_y+18), "Oversized reads are denied", SANSB(21), RED)
text(d, (639, chip_y+52), "An unranged read over the limit is refused.", SANS(19), BODY)
text(d, (60, H-40), "Runs the published context-mode package unmodified · github.com/TeFuirnever/dsh-context-mode-pure", SANS(18), MUTE)
im.save(os.path.join(OUT, "how-it-works.png"))
print("how-it-works.png", im.size)

# ---------------- Image 2: context saved ----------------
W, H = 1200, 800
im = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(im)
text(d, (60, 46), "What stays in the model's context", SANSB(40), INK)
text(d, (60, 100), "Real numbers from a live run: a 900-line command result (43,092 bytes).", SANS(23), MUTE)

# two panels
panel_top, panel_bot = 170, 700
bar_max_h = 360
# left: without
lx0, lx1 = 90, 560
card(d, (60, 150, 580, 700), fill=(254,242,242), outline=(254,202,202), r=18)
text(d, (320, 182), "Without the plugin", SANSB(26), RED, anchor="mm")
# bar proportional to 43092
base_y = 600
h_without = bar_max_h
d.rounded_rectangle((lx0+120, base_y-h_without, lx1-120, base_y), radius=10, fill=RED)
text(d, (320, base_y-h_without-18), "43,092 bytes", SANSB(24), RED, anchor="mm")
for i, ln in enumerate(["Kept in context in full,", "re-sent on every later turn."]):
    text(d, (320, base_y+26+i*26), ln, SANS(20), BODY, anchor="mm")
# right: with
rx0, rx1 = 640, 1110
card(d, (620, 150, 1140, 700), fill=(236,253,245), outline=(167,243,208), r=18)
text(d, (880, 182), "With dsh-context-mode-pure", SANSB(26), GREEN, anchor="mm")
h_with = max(6, int(bar_max_h * 200 / 43092))
d.rounded_rectangle((rx0+120, base_y-h_with, rx1-120, base_y), radius=4, fill=GREEN)
text(d, (880, base_y-h_with-18), "≈200-char pointer", SANSB(24), GREEN, anchor="mm")
for i, ln in enumerate(["Full text on disk; only the", "needed lines fetched on demand."]):
    text(d, (880, base_y+26+i*26), ln, SANS(20), BODY, anchor="mm")
text(d, (60, H-40), "The pointer names a ctx_search query; the rest of the output never enters the conversation.", SANS(18), MUTE)
im.save(os.path.join(OUT, "context-saved.png"))
print("context-saved.png", im.size)
