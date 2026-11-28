import re,json,sys
ver, src, note = sys.argv[1], sys.argv[2], sys.argv[3]
s=open('page/index.html').read()
m=re.search(r'(<script id="data" type="application/json">)(.*?)(</script>)',s,re.S)
d=json.loads(m.group(2)); old=d['ver']
full=open(src).read()
def split(t,n):
    L=t.split('\n'); out=[]; per=len(t)/n; cur=[]; size=0
    for l in L:
        cur.append(l); size+=len(l)+1
        if size>=per*(len(out)+1) and len(out)<n-1: out.append('\n'.join(cur)+'\n'); cur=[]
    out.append('\n'.join(cur)); return out
p2,p3=split(full,2),split(full,3)
assert ''.join(p2)==full and ''.join(p3)==full and len(p2)==2 and len(p3)==3
d.update(ver=ver,full=full,p2=p2,p3=p3)
head, tail = s[:m.start(2)], s[m.end(2):]
kb=round(len(full.encode())/1024)
head=re.sub(r'version [\d.]+ · \d+ KB', f'version {ver} · {kb} KB', head)
head=head.replace(f'<h2>New in {old}</h2>', f'<h2>New in {ver}</h2>')
li=f'<li><b>{old}:</b>'
assert head.count(li)==1
head=head.replace(li, f'<li><b>{ver}:</b> {note}</li>\n      '+li)
s=head+json.dumps(d).replace('</','<\\/')+tail
open('page/index.html','w').write(s)
d2=json.loads(re.search(r'<script id="data" type="application/json">(.*?)</script>',s,re.S).group(1))
print(kb, d2['ver'], d2['full']==full, ''.join(d2['p2'])==full, ''.join(d2['p3'])==full, len(d2['probe']), s.count('\n'))
