# Erzeugt die Bilder der Website neu. Braucht Playwright, Chrome und Pillow und vorher einen Bau.
from pruef import *;import datetime,io
from playwright.sync_api import sync_playwright
from PIL import Image
U=an();Z=os.path.join(HIER,'seite','bilder','')
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    def bild(name,wer,suche,uhr,tun=None,masse=(390,780),dunkel=False):
        c=b.new_context(viewport=dict(width=masse[0],height=masse[1]),device_scale_factor=2,locale='de-DE',timezone_id='Europe/Berlin',color_scheme='dark' if dunkel else 'light')
        g=c.new_page();horche(g,name);g.clock.install(time=datetime.datetime(2027,3,9,uhr[0]-1,uhr[1],tzinfo=datetime.timezone.utc))
        g.goto(U+'lizenzen.txt')
        g.goto(U+'demo.html');g.evaluate('Familie.bereit');g.clock.run_for(3000)
        g.evaluate("""([w,s,b,h])=>{document.head.querySelectorAll('link').forEach(l=>l.remove());document.body.replaceChildren();document.body.style.margin=0;Familie.melde('foto',w);const f=document.createElement('iframe');f.name='foto';f.style.cssText=`border:0;display:block;width:${b}px;height:${h}px`;f.src='demo/app/index.html'+s;document.body.append(f)}""",[wer,suche,*masse])
        f=g.frame_locator('iframe');
        for _ in range(8): g.wait_for_timeout(200);g.clock.run_for(500)
        if tun: tun(f,g)
        for _ in range(4): g.wait_for_timeout(150);g.clock.run_for(2500)
        Image.open(io.BytesIO(g.screenshot())).convert('RGB').save(Z+name+'.jpg',quality=84,optimize=False);c.close()
    def tiefer(f,g):
        for _ in range(3): g.wait_for_timeout(200);g.clock.run_for(600)
        next(x for x in g.frames if x.name=='foto').evaluate("scrollTo(0,120)")
    bild('tafel','tafel','',(6,45),masse=(1180,760))
    bild('lena',3,'?ansicht=heute',(7,20))
    bild('kalender',1,'?ansicht=kalender',(12,40),tiefer)
    bild('einkauf',1,'?ansicht=einkauf&liste=1',(17,15))
    bild('packliste',3,'?ansicht=einkauf&packliste=2',(19,30))
    def safe(f,g):
        for _ in range(5): g.wait_for_timeout(200);g.clock.run_for(600)
        fr=next(x for x in g.frames if x.name=='foto')
        fr.evaluate("""async()=>{const roh=zufall(32);const [key,recovery,proof]=await Promise.all([verpacke(roh,'vier kurze Woerter hier','member'),verpacke(roh,neuerCode(32),'recovery'),nachweisVon(roh)]);await api('POST','safe',{key,recovery,proof});await ladeSafe();await oeffneSafe(roh);
          for(const [title,category,member,expires] of [['Reisepass','ausweise',1,'2031-05-14'],['Personalausweis','ausweise',2,'2029-08-02'],['Kinderreisepass','ausweise',4,'2027-06-20'],['Geburtsurkunde','ausweise',3,null],['Hausratversicherung','versicherungen','alle',null],['Impfpass','gesundheit',3,null]]){const uid=hexVon(zufall(16));const an={title,category,member,note:'',expires,remind:expires?'3,1':null,files:[]};await safeApi('POST','docs',{uid,data:zuBase64(await verschluessle(tresor.key,bytesVon(JSON.stringify(an)),`safe-doc:${uid}`)),expires,remind:an.remind,files:[]})}await ladeDokumente();zustand.neuZeichnen()}""")
    bild('safe',1,'?ansicht=infos&safe=1',(22,0),safe,dunkel=True)
    b.close()
