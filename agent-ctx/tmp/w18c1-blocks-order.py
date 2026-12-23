import re
src = open('/home/z/mindustry-ref/core/core/src/mindustry/content/Blocks.java').read()
start = src.index('public static void load(){')
body = src[start:]
# match: name = new Class("literal")  OR  name = new OreBlock(Items.xxx)  (multi-line ok)
pat = re.compile(r'(\w+)\s*=\s*new\s+([\w.]+)\(\s*(?:"([^"]*)"|Items\.(\w+))')
order = []
for m in pat.finditer(body):
    var, cls, lit, item = m.group(1), m.group(2), m.group(3), m.group(4)
    if lit is not None:
        name = lit
    else:
        name = 'ore-' + item
    order.append((var, cls, name))
    if var == 'cliff':
        for i in range(1, 13):
            order.append(('block%d' % i, 'ConstructBlock', 'block-%d' % i))
print('total parsed:', len(order))
nonsq = [1, 2, 3, 4, 61, 62, 63, 64, 65, 66, 67, 68, 97, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 161, 162, 163, 164, 165, 166, 199, 200, 211, 230, 231, 250, 251, 252, 253, 254, 255, 256, 275, 276, 278, 281, 282, 283, 284, 285, 295, 298, 299, 300, 301, 302, 303, 317, 318, 319, 320, 321, 322, 324, 332, 337, 338, 342, 343, 344, 347, 348, 367, 368, 369, 370, 371, 372, 373, 374, 375, 376, 397, 410, 411, 419, 426, 427, 428, 431, 432, 433, 442]
out = []
for i in nonsq:
    out.append('%d:%s' % (i, order[i][2] if i < len(order) else '???'))
print(' '.join(out))
print()
# also dump indices 55-70 and 155-175 for context
print('ctx55-70:', ' '.join('%d:%s' % (i, order[i][2]) for i in range(55, 71)))
print('ctx155-175:', ' '.join('%d:%s' % (i, order[i][2]) for i in range(155, 176)))
print('ctx245-260:', ' '.join('%d:%s' % (i, order[i][2]) for i in range(245, 261)))
print('ctx273-290:', ' '.join('%d:%s' % (i, order[i][2]) for i in range(273, 291)))
