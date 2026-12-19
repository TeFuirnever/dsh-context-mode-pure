from PIL import Image, ImageDraw, ImageFont
import os

OUT = r"E:\Video\dsh-context-mode\docs\assets"
F = r"C:\Windows\Fonts"
def font(name, size): return ImageFont.truetype(os.path.join(F, name), size)
MONO   = lambda s: font("consola.ttf", s)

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

# Every language draws the same two figures; only the wording and the font
# change. English is the original wording, Chinese is the translation that
# README.zh-CN.md uses. The file name gets the language suffix, so the English
# figures stay how-it-works.png and context-saved.png.
LANGS = [
    {
        "suffix": "",
        "sans": "segoeui.ttf",
        "sansb": "segoeuib.ttf",
        "how": {
            "title": "How dsh-context-mode-pure works",
            "subtitle": "Large tool output stays out of the conversation — and stays searchable.",
            "steps": [
                ("1", "A tool runs", "pwsh · bash · read · grep · web_fetch", None),
                ("2", "The full result is stored on disk", "context-mode keeps it in its own index under ~/.dsh/context-mode", None),
                ("3", "The conversation sees only one line", None, 'Cut, 43092 B. Call ctx_search({queries:[…], source:"s1"}) …'),
                ("4", "Later, the model fetches just what it needs", "ctx_search(query) returns only the matching lines, not the whole dump", None),
            ],
            "ok": ("Small results pass through unchanged", "Nothing under the threshold is touched."),
            "deny": ("Oversized reads are denied", "An unranged read over the limit is refused."),
            "footer": "Runs the published context-mode package unmodified · github.com/TeFuirnever/dsh-context-mode-pure",
        },
        "saved": {
            "title": "What stays in the model's context",
            "subtitle": "Real numbers from a live run: a 900-line command result (43,092 bytes).",
            "without": "Without the plugin",
            "bytes": "43,092 bytes",
            "without_lines": ["Kept in context in full,", "re-sent on every later turn."],
            "with": "With dsh-context-mode-pure",
            "pointer": "≈200-char pointer",
            "with_lines": ["Full text on disk; only the", "needed lines fetched on demand."],
            "footer": "The pointer names a ctx_search query; the rest of the output never enters the conversation.",
        },
    },
    {
        "suffix": ".zh",
        "sans": "msyh.ttc",
        "sansb": "msyhbd.ttc",
        "how": {
            "title": "dsh-context-mode-pure 工作原理",
            "subtitle": "过长的工具输出不进入对话，并且随时可以搜回来。",
            "steps": [
                ("1", "工具运行", "pwsh · bash · read · grep · web_fetch", None),
                ("2", "完整结果存到磁盘", "context-mode 把它存进自己的索引：~/.dsh/context-mode", None),
                ("3", "对话里只看到一行", None, 'Cut, 43092 B. Call ctx_search({queries:[…], source:"s1"}) …'),
                ("4", "之后，模型只取回需要的那部分", "ctx_search(query) 只返回匹配的行，而不是整段输出", None),
            ],
            "ok": ("小结果原样通过", "低于阈值的内容不受影响。"),
            "deny": ("过大的读取会被拒绝", "超过上限且未指定范围的读取会被拒绝。"),
            "footer": "不做修改地运行发布版 context-mode · github.com/TeFuirnever/dsh-context-mode-pure",
        },
        "saved": {
            "title": "留在模型上下文里的内容",
            "subtitle": "来自一次真实运行的数据：一个 900 行的命令结果（43,092 字节）。",
            "without": "不装插件",
            "bytes": "43,092 字节",
            "without_lines": ["完整留在上下文里，", "之后每一轮都重新发送。"],
            "with": "使用 dsh-context-mode-pure",
            "pointer": "≈200 字符的指引",
            "with_lines": ["全文在磁盘上；", "只按需取回需要的几行。"],
            "footer": "指引里带着 ctx_search 查询，其余输出不会进入对话。",
        },
    },
]

def card(d, box, fill=CARD, outline=BORDER, r=18, w=2):
    d.rounded_rectangle(box, radius=r, fill=fill, outline=outline, width=w)

def text(d, xy, s, f, fill=INK, anchor="la"):
    d.text(xy, s, font=f, fill=fill, anchor=anchor)

def arrow_down(d, x, y0, y1, color=BLUE, w=4, head=12):
    d.line([(x, y0), (x, y1-head)], fill=color, width=w)
    d.polygon([(x-head, y1-head), (x+head, y1-head), (x, y1)], fill=color)

# ---------------- Image 1: how it works ----------------
def how_it_works(lang):
    SANS  = lambda s: font(lang["sans"], s)
    SANSB = lambda s: font(lang["sansb"], s)
    t = lang["how"]
    W, H = 1200, 1040
    im = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(im)
    text(d, (60, 46), t["title"], SANSB(40), INK)
    text(d, (60, 100), t["subtitle"], SANS(23), MUTE)

    x0, x1 = 60, 1140
    y = 158
    heights = [104, 104, 128, 104]
    for (num, title, desc, code), hh in zip(t["steps"], heights):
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
    text(d, (84, chip_y+18), t["ok"][0], SANSB(21), GREEN)
    text(d, (84, chip_y+52), t["ok"][1], SANS(19), BODY)
    card(d, (615, chip_y, 1140, chip_y+92), fill=(254,242,242), outline=(254,202,202), r=14)
    text(d, (639, chip_y+18), t["deny"][0], SANSB(21), RED)
    text(d, (639, chip_y+52), t["deny"][1], SANS(19), BODY)
    text(d, (60, H-40), t["footer"], SANS(18), MUTE)
    name = "how-it-works" + lang["suffix"] + ".png"
    im.save(os.path.join(OUT, name))
    print(name, im.size)

# ---------------- Image 2: context saved ----------------
def context_saved(lang):
    SANS  = lambda s: font(lang["sans"], s)
    SANSB = lambda s: font(lang["sansb"], s)
    t = lang["saved"]
    W, H = 1200, 800
    im = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(im)
    text(d, (60, 46), t["title"], SANSB(40), INK)
    text(d, (60, 100), t["subtitle"], SANS(23), MUTE)

    # two panels
    panel_top, panel_bot = 170, 700
    bar_max_h = 360
    # left: without
    lx0, lx1 = 90, 560
    card(d, (60, 150, 580, 700), fill=(254,242,242), outline=(254,202,202), r=18)
    text(d, (320, 182), t["without"], SANSB(26), RED, anchor="mm")
    # bar proportional to 43092
    base_y = 600
    h_without = bar_max_h
    d.rounded_rectangle((lx0+120, base_y-h_without, lx1-120, base_y), radius=10, fill=RED)
    text(d, (320, base_y-h_without-18), t["bytes"], SANSB(24), RED, anchor="mm")
    for i, ln in enumerate(t["without_lines"]):
        text(d, (320, base_y+26+i*26), ln, SANS(20), BODY, anchor="mm")
    # right: with
    rx0, rx1 = 640, 1110
    card(d, (620, 150, 1140, 700), fill=(236,253,245), outline=(167,243,208), r=18)
    text(d, (880, 182), t["with"], SANSB(26), GREEN, anchor="mm")
    h_with = max(6, int(bar_max_h * 200 / 43092))
    d.rounded_rectangle((rx0+120, base_y-h_with, rx1-120, base_y), radius=4, fill=GREEN)
    text(d, (880, base_y-h_with-18), t["pointer"], SANSB(24), GREEN, anchor="mm")
    for i, ln in enumerate(t["with_lines"]):
        text(d, (880, base_y+26+i*26), ln, SANS(20), BODY, anchor="mm")
    text(d, (60, H-40), t["footer"], SANS(18), MUTE)
    name = "context-saved" + lang["suffix"] + ".png"
    im.save(os.path.join(OUT, name))
    print(name, im.size)

for lang in LANGS:
    how_it_works(lang)
    context_saved(lang)
