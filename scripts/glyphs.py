#!/usr/bin/env python3
# 界面里那些文字符号（▾ ▸ ▶ ✓ × → ♪ 等）各家字体画得粗细不一，看着像没做完。
# 这里把它们画成同一套线条图标，做成一个只管这几个符号的小字体，排在字体列表最前面，全站一起生效。
# 用法：python3 scripts/glyphs.py   （需要 fonttools、skia-pathops、brotli）→ web/font/sign.woff2
import math, os, sys
from pathops import Path, LineCap, LineJoin, PathOp, op, ArcSize, Direction
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen

# 图标画在 24×24 的格子里（和常见线条图标一样），线宽 1.9，和正文笔画差不多粗；一格 = 40 个字体单位，图标中线落在汉字的中线上
UPM, K, MID, W = 1000, 40.0, 380, 1.9


def line(pts, closed=False, w=W):
    p = Path()
    p.moveTo(*pts[0])
    for q in pts[1:]:
        p.lineTo(*q)
    if closed:
        p.close()
    p.stroke(w, LineCap.ROUND_CAP, LineJoin.ROUND_JOIN, 4)
    p.convertConicsToQuads(0.02)
    return p


def fill(pts, soft=1.4):
    """实心多边形，角稍微磨圆"""
    p = Path()
    p.moveTo(*pts[0])
    for q in pts[1:]:
        p.lineTo(*q)
    p.close()
    return op(p, line(pts, True, soft), PathOp.UNION, fix_winding=True)


def dot(cx, cy, r):
    p = Path()
    p.moveTo(cx + r, cy)
    p.arcTo(r, r, 0, ArcSize.SMALL, Direction.CW, cx - r, cy)
    p.arcTo(r, r, 0, ArcSize.SMALL, Direction.CW, cx + r, cy)
    p.close()
    p.convertConicsToQuads(0.02)
    return p


def curve(build, w=W):
    p = Path()
    build(p)
    p.stroke(w, LineCap.ROUND_CAP, LineJoin.ROUND_JOIN, 4)
    p.convertConicsToQuads(0.02)
    return p


def star():
    pts = []
    for i in range(10):
        a = -math.pi / 2 + i * math.pi / 5
        r = 8.2 if i % 2 == 0 else 3.5
        pts.append((12 + r * math.cos(a), 12.6 + r * math.sin(a)))
    return fill(pts, 1.6)


def refresh():
    def arc(p):
        p.moveTo(20.5, 12)
        p.arcTo(8.5, 8.5, 0, ArcSize.LARGE, Direction.CW, 12, 3.5)
        p.arcTo(8.5, 8.5, 0, ArcSize.SMALL, Direction.CW, 18.0, 6.0)
        p.lineTo(20.5, 8.5)
    return [curve(arc), line([(20.5, 3.5), (20.5, 8.5), (15.5, 8.5)])]


def note():
    def flag(p):
        p.moveTo(11.6, 4.8)
        p.cubicTo(13.2, 7.2, 17.4, 7.2, 17.4, 11.4)
    return [dot(8.4, 17.3, 3.1), line([(11.5, 17.3), (11.5, 4.8)], w=1.8), curve(flag, 1.8)]


def frame():
    r = Path()
    x0, y0, x1, y1, c = 4.5, 5.5, 19.5, 18.5, 2.2
    r.moveTo(x0 + c, y0); r.lineTo(x1 - c, y0); r.arcTo(c, c, 0, ArcSize.SMALL, Direction.CW, x1, y0 + c)
    r.lineTo(x1, y1 - c); r.arcTo(c, c, 0, ArcSize.SMALL, Direction.CW, x1 - c, y1)
    r.lineTo(x0 + c, y1); r.arcTo(c, c, 0, ArcSize.SMALL, Direction.CW, x0, y1 - c)
    r.lineTo(x0, y0 + c); r.arcTo(c, c, 0, ArcSize.SMALL, Direction.CW, x0 + c, y0)
    r.close()
    r.stroke(1.8, LineCap.ROUND_CAP, LineJoin.ROUND_JOIN, 4)
    r.convertConicsToQuads(0.02)
    return [r, line([(4.8, 16.2), (9.4, 12), (13, 15.4), (15.4, 13.4), (19.2, 16.6)], w=1.7), dot(15.2, 9.6, 1.25)]


# 名字: (几块拼起来, 左右各留几格, [码位…])
GLYPHS = {
    'chevdown': ([line([(6.6, 9.4), (12, 14.8), (17.4, 9.4)])], 1.8, [0x25BE, 0x25BC, 0x2304]),
    'chevup': ([line([(6.6, 14.6), (12, 9.2), (17.4, 14.6)])], 1.8, [0x25B4, 0x25B2]),
    'chevright': ([line([(9.4, 6.6), (14.8, 12), (9.4, 17.4)])], 2.2, [0x25B8, 0x25BA, 0x203A]),
    'chevleft': ([line([(14.6, 6.6), (9.2, 12), (14.6, 17.4)])], 2.2, [0x25C2, 0x25C0, 0x2039]),
    'play': ([fill([(7.6, 5.4), (7.6, 18.6), (19, 12)], 1.5)], 1.6, [0x25B6]),
    'pause': ([line([(12, 6.4), (12, 17.6)], w=3.0)], 1.35, [0x275A]),
    'close': ([line([(6.4, 6.4), (17.6, 17.6)]), line([(17.6, 6.4), (6.4, 17.6)])], 2.2, [0x00D7, 0x2715, 0x2716]),
    'check': ([line([(5, 12.6), (9.8, 17.2), (19, 7.4)])], 2.0, [0x2713, 0x2714]),
    'right': ([line([(4.6, 12), (19.4, 12)]), line([(13.8, 6.4), (19.4, 12), (13.8, 17.6)])], 2.0, [0x2192, 0x279C, 0x2794]),
    'left': ([line([(19.4, 12), (4.6, 12)]), line([(10.2, 6.4), (4.6, 12), (10.2, 17.6)])], 2.0, [0x2190]),
    'up': ([line([(12, 19.4), (12, 4.6)]), line([(6.4, 10.2), (12, 4.6), (17.6, 10.2)])], 2.0, [0x2191]),
    'down': ([line([(12, 4.6), (12, 19.4)]), line([(6.4, 13.8), (12, 19.4), (17.6, 13.8)])], 2.0, [0x2193]),
    'upright': ([line([(7, 17), (17, 7)]), line([(9, 7), (17, 7), (17, 15)])], 2.0, [0x2197]),
    'downright': ([line([(7, 7), (17, 17)]), line([(17, 9), (17, 17), (9, 17)])], 2.0, [0x2198]),
    'turn': ([line([(6.5, 5), (6.5, 13.5), (18.5, 13.5)]), line([(14.5, 9.5), (18.5, 13.5), (14.5, 17.5)])], 2.0, [0x21B3]),
    'refresh': (refresh(), 2.0, [0x21BB, 0x27F3]),
    'more': ([dot(5.8, 12, 1.4), dot(12, 12, 1.4), dot(18.2, 12, 1.4)], 2.0, [0x22EF]),
    'warn': ([line([(12, 4.2), (20.8, 19.4), (3.2, 19.4)], True, 1.9), line([(12, 9.8), (12, 13.8)], w=1.9), dot(12, 16.7, 1.15)], 1.8, [0x26A0]),
    'star': ([star()], 1.8, [0x2605]),
    'note': (note(), 2.2, [0x266A]),
    'picture': (frame(), 1.8, [0x25A3]),
}


def build(out):
    order, cmap, glyphs, metrics = ['.notdef'], {}, {}, {}
    empty = TTGlyphPen(None)
    glyphs['.notdef'] = empty.glyph()
    metrics['.notdef'] = (500, 0)
    for name, (parts, pad, codes) in GLYPHS.items():
        shape = parts[0]
        for more in parts[1:]:
            shape = op(shape, more, PathOp.UNION, fix_winding=True)
        shape.simplify(fix_winding=True, keep_starting_points=False)
        shape.convertConicsToQuads(0.05)
        x0, _y0, x1, _y1 = shape.bounds
        pen = TTGlyphPen(None)
        # 格子的 y 朝下，字体的 y 朝上；(12, 12) 落在 (…, MID)
        shape.draw(Cu2QuPen(TransformPen(pen, (K, 0, 0, -K, (pad - x0) * K, MID + 12 * K)), 0.6, reverse_direction=True))
        g = pen.glyph()
        order.append(name)
        glyphs[name] = g
        metrics[name] = (round((x1 - x0 + pad * 2) * K), round(pad * K))
        for c in codes:
            cmap[c] = name
    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=880, descent=-120)
    fb.setupNameTable({'familyName': 'YY Sign', 'styleName': 'Regular'})
    fb.setupOS2(sTypoAscender=880, sTypoDescender=-120, sTypoLineGap=0, usWinAscent=880, usWinDescent=120, sxHeight=500, sCapHeight=730)
    fb.setupPost()
    fb.font.flavor = 'woff2'
    fb.save(out)
    codes = sorted(cmap)
    print(out, os.path.getsize(out), '字节', len(order) - 1, '个图标')
    print('unicode-range:' + ','.join(f'U+{c:X}' for c in codes))


if __name__ == '__main__':
    here = os.path.dirname(os.path.abspath(__file__))
    build(sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, '..', 'web', 'font', 'sign.woff2'))
