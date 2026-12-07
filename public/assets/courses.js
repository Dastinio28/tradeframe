/* Tradeframe Courses — shared behaviour for /courses/* (deferred, after
   /assets/courses-data.js). No dependencies. Exposes window.TFC:
     TFC.fmt      number formatters (true minus, tabular-friendly)
     TFC.draw     responsive SVG chart renderer from a JSON spec
     TFC.lab      wires an interactive lab (inputs/segments -> compute fn)
     TFC.rng      seeded PRNG (mulberry32) for reproducible simulations
   Auto-wires on load: app-return links, done toggles, cover art, lesson rail
   + reading progress, [data-chart] specs, [data-switch] toggles, quiz,
   prev/next pager, hub progress + filters, scroll reveal.
   Authoring guide: docs/courses-guide.md. */
(function(){
  'use strict';
  var D=document,W=window,ROOT=D.documentElement;
  var RM=W.matchMedia&&W.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var TF=W.tfCourses||{list:[],done:function(){return [];},setDone:function(){},isDone:function(){return false;},bySlug:function(){return null;},coverSvg:function(){return '';}};
  var LIST=W.TF_COURSES||TF.list||[];
  var TFC=W.TFC=W.TFC||{};
  function $(s,r){return (r||D).querySelector(s);}
  function $$(s,r){return Array.prototype.slice.call((r||D).querySelectorAll(s));}
  function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
  function pad2(n){return (n<10?'0':'')+n;}
  var SLUG=D.body.getAttribute('data-course')||'';
  var ICON={
    check:'<polyline points="20 6 9 17 4 12"/>',
    x:'<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    arrowR:'<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
    arrowL:'<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
    quiz:'<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    retry:'<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>'
  };
  function ico(n,cls){return '<svg'+(cls?' class="'+cls+'"':'')+' width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+ICON[n]+'</svg>';}
  TFC.icon=ico;

  /* ── FORMATTERS ─────────────────────────────────────────
     All take plain numbers. Percent formatters take percent units (25 -> "25%").
     By name: TFC.fmt.by('spct1', 25) -> "+25.0%". Names: n, pct, spct, usd,
     susd, r (signed R), x (multiplier), int. A trailing digit = decimals. */
  var MINUS='−',NF={};
  function num(v,d){
    if(!isFinite(v))return '—';
    d=d==null?0:d;var a=Math.abs(v);
    var s=(NF[d]||(NF[d]=new Intl.NumberFormat('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}))).format(a);
    if(+s.replace(/,/g,'')===0)return s;
    return (v<0?MINUS:'')+s;
  }
  function signed(v,d){var s=num(v,d);return (v>0&&+Math.abs(v).toFixed(d||0)!==0?'+':'')+s;}
  var fmt=TFC.fmt={
    n:num,
    int:function(v){return num(Math.round(v),0);},
    pct:function(v,d){return num(v,d)+'%';},
    spct:function(v,d){return signed(v,d)+'%';},
    usd:function(v,d){var s=num(Math.abs(v),d);return (v<0?MINUS:'')+'$'+s;},
    susd:function(v,d){return (v>0?'+':'')+fmt.usd(v,d);},
    r:function(v,d){return signed(v,d==null?2:d)+'R';},
    x:function(v,d){return '×'+num(v,d==null?1:d);},
    by:function(name,v){
      if(typeof name==='function')return name(v);
      var m=/^([a-z]+)(\d)?$/.exec(name||'n');if(!m||!fmt[m[1]]||m[1]==='by')return String(v);
      return fmt[m[1]](v,m[2]==null?undefined:+m[2]);
    }
  };

  /* ── SEEDED PRNG ── TFC.rng(seed) -> function returning [0,1) */
  TFC.rng=function(seed){var a=seed>>>0||1;return function(){a=(a+0x6D2B79F5)|0;var t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return ((t^(t>>>14))>>>0)/4294967296;};};

  /* ── APP RETURN ─────────────────────────────────────────
     Courses are internal to the journal app: every [data-app-back] always
     points to /app.html#courses labelled "Back to journal". */
  TFC.fromApp=true;
  function initAppBack(){
    ROOT.classList.add('tf-from-app');
    $$('[data-app-back]').forEach(function(a){
      a.setAttribute('href','/app.html#courses');
      var l=$('[data-app-back-label]',a)||$('span',a);
      if(l)l.textContent='Back to journal';else a.textContent='Back to journal';
      a.setAttribute('aria-label','Back to journal');
    });
    $$('[data-app-hide]').forEach(function(e){e.hidden=true;});
    /* "Course 02 / N": total always comes from the catalog */
    $$('.crs-chip').forEach(function(c){
      var m=/^Course (\d+) \/ \d+$/.exec((c.textContent||'').trim());
      if(m&&LIST.length)c.textContent='Course '+m[1]+' / '+pad2(LIST.length).replace(/^0/,'');
    });
  }

  /* ── DONE STATE ── [data-course-done-toggle] buttons (aria-pressed) */
  function syncDone(){
    if(!SLUG)return;
    var on=TF.isDone(SLUG);
    ROOT.classList.toggle('crs-is-done',on);
    $$('[data-course-done-toggle]').forEach(function(b){
      b.setAttribute('aria-pressed',on?'true':'false');
      var l=$('[data-done-label]',b);if(l)l.textContent=on?'Completed':'Mark as complete';
    });
    $$('[data-done-chip]').forEach(function(c){c.hidden=!on;});
  }
  TFC.setDone=function(on){if(!SLUG)return;TF.setDone(SLUG,on);syncDone();try{D.dispatchEvent(new CustomEvent('tf:course-done',{detail:{slug:SLUG,done:on}}));}catch(e){}};
  function initDone(){
    $$('[data-course-done-toggle]').forEach(function(b){
      b.addEventListener('click',function(){TFC.setDone(!TF.isDone(SLUG));});
    });
    syncDone();
  }

  /* ── COVERS ── [data-course-cover] (value = slug, defaults to the page's) */
  function initCovers(){
    $$('[data-course-cover]').forEach(function(el){
      if(el.querySelector('svg'))return;
      var c=TF.bySlug(el.getAttribute('data-course-cover')||SLUG);
      if(c)el.innerHTML=TF.coverSvg(c,el.getAttribute('data-cover-label')||'');
    });
  }

  /* ── LESSON RAIL + READING PROGRESS ─────────────────────
     Sections with [data-step="Short title"] and an id become rail dots.
     data-step-kind="quiz" renders a check icon instead of a number. */
  function initRail(){
    var rail=$('[data-rail]');
    var nav=$('.nav');
    function setVars(){
      if(nav)ROOT.style.setProperty('--nav-h',nav.offsetHeight+'px');
      if(rail)ROOT.style.setProperty('--crs-rail-h',rail.offsetHeight+'px');
    }
    setVars();W.addEventListener('resize',setVars,{passive:true});
    var bar=rail?$('[data-rail-bar]',rail):$('[data-progress-bar]');
    var steps=$$('[data-step]');
    var list=rail?$('[data-rail-steps]',rail):null;
    var now=rail?$('[data-rail-now]',rail):null;
    var dots=[];var lessonN=0;
    if(list){
      list.innerHTML='';
      steps.forEach(function(s){
        var quiz=s.getAttribute('data-step-kind')==='quiz';
        if(!quiz)lessonN++;
        var li=D.createElement('li');
        var a=D.createElement('a');a.className='crs-dot';a.href='#'+s.id;
        a.setAttribute('aria-label',(quiz?'Quiz':'Lesson '+lessonN)+': '+s.getAttribute('data-step'));
        a.innerHTML=quiz?ico('quiz'):String(lessonN);
        a._label=(quiz?'Quiz':'Lesson '+lessonN);a._title=s.getAttribute('data-step');
        li.appendChild(a);list.appendChild(li);dots.push(a);
      });
    }
    var cur=-2,ticking=false;
    function update(){
      ticking=false;
      var max=ROOT.scrollHeight-W.innerHeight;
      if(bar)bar.style.setProperty('--p',max>0?clamp(W.scrollY/max,0,1).toFixed(4):0);
      if(!dots.length)return;
      var line=(rail?rail.getBoundingClientRect().bottom:0)+W.innerHeight*0.3;
      var idx=-1;
      for(var i=0;i<steps.length;i++){if(steps[i].getBoundingClientRect().top<=line)idx=i;}
      if(idx===cur)return;cur=idx;
      dots.forEach(function(d,i){
        d.classList.toggle('is-now',i===idx);d.classList.toggle('is-past',i<idx);
        if(i===idx)d.setAttribute('aria-current','step');else d.removeAttribute('aria-current');
      });
      if(now){
        var b=$('b',now),t=$('span',now);
        if(idx<0){if(b)b.textContent='Course';if(t)t.textContent=now.getAttribute('data-rail-now')||'';}
        else{if(b)b.textContent=dots[idx]._label;if(t)t.textContent=dots[idx]._title;}
      }
    }
    function onScroll(){if(!ticking){ticking=true;W.requestAnimationFrame(update);}}
    W.addEventListener('scroll',onScroll,{passive:true});W.addEventListener('resize',onScroll,{passive:true});
    update();
  }

  /* ── CHART RENDERER ─────────────────────────────────────
     TFC.draw(el, spec). Drawn at the container's real pixel width (1 unit =
     1 px) so text stays 11-12 px on phones and desktops. Redraws on resize.
     See docs/courses-guide.md for the full spec. */
  var TONE={a:'var(--accent)',b:'var(--accent-b)',pos:'var(--pos)',neg:'var(--neg)',text:'var(--text)',text2:'var(--text2)',text3:'var(--text3)',long:'var(--long)',short:'var(--short)',border:'var(--border2)'};
  var uid=0;
  function tone(t){return TONE[t]||t||TONE.a;}
  function monotone(p){
    var n=p.length;if(n<3)return 'M'+p.map(function(q){return q[0].toFixed(1)+','+q[1].toFixed(1);}).join('L');
    var dx=[],dy=[],m=[],t=[];
    for(var i=0;i<n-1;i++){dx[i]=p[i+1][0]-p[i][0];dy[i]=p[i+1][1]-p[i][1];m[i]=dx[i]?dy[i]/dx[i]:0;}
    t[0]=m[0];t[n-1]=m[n-2];
    for(i=1;i<n-1;i++){t[i]=(m[i-1]*m[i]<=0)?0:(3*(dx[i-1]+dx[i]))/((2*dx[i]+dx[i-1])/m[i-1]+(dx[i]+2*dx[i-1])/m[i]);}
    var d='M'+p[0][0].toFixed(1)+','+p[0][1].toFixed(1);
    for(i=0;i<n-1;i++){var h=dx[i]/3;d+='C'+(p[i][0]+h).toFixed(1)+','+(p[i][1]+t[i]*h).toFixed(1)+' '+(p[i+1][0]-h).toFixed(1)+','+(p[i+1][1]-t[i+1]*h).toFixed(1)+' '+p[i+1][0].toFixed(1)+','+p[i+1][1].toFixed(1);}
    return d;
  }
  function linePath(p,curve,step){
    if(curve)return monotone(p);
    if(step){var d='M'+p[0][0].toFixed(1)+','+p[0][1].toFixed(1);for(var i=1;i<p.length;i++)d+='H'+p[i][0].toFixed(1)+'V'+p[i][1].toFixed(1);return d;}
    return 'M'+p.map(function(q){return q[0].toFixed(1)+','+q[1].toFixed(1);}).join('L');
  }
  function tw(s,size){return String(s).length*(size||11)*0.58;}
  function txt(x,y,s,o){
    o=o||{};
    return '<text x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'"'+(o.anchor&&o.anchor!=='start'?' text-anchor="'+o.anchor+'"':'')+(o.cls?' class="'+o.cls+'"':'')+' style="fill:'+tone(o.tone||'text3')+(o.size?';font-size:'+o.size+'px':'')+'">'+esc(s)+'</text>';
  }
  function draw(el,spec){
    if(typeof el==='string')el=$(el);
    if(!el||!spec)return;
    el._spec=spec;
    var w=Math.floor(el.clientWidth);
    if(!w)return;
    el._w=w;
    var sm=w<480;
    var H=sm?(spec.hs||Math.round((spec.h||240)*0.86)):(spec.h||240);
    var P={t:14,r:14,b:28,l:40};
    var k;for(k in (spec.pad||{}))P[k]=spec.pad[k];
    if(sm&&spec.padS)for(k in spec.padS)P[k]=spec.padS[k];
    if(spec.xTitle)P.b+=16;
    if(spec.yTitle)P.t+=18;
    var xb=spec.x||[0,1],yb=spec.y||[0,1],ylog=!!spec.ylog;
    var iw=w-P.l-P.r,ih=H-P.t-P.b;
    function X(v){return P.l+(v-xb[0])/(xb[1]-xb[0])*iw;}
    function Y(v){
      if(ylog){v=Math.max(v,yb[0]*0.5);return P.t+(1-(Math.log(v)-Math.log(yb[0]))/(Math.log(yb[1])-Math.log(yb[0])))*ih;}
      return P.t+(1-(v-yb[0])/(yb[1]-yb[0]))*ih;
    }
    var id='c'+(++uid);
    var defs='',back='',mid='',front='';
    var yf=spec.yFmt||'n',xf=spec.xFmt||'n';
    // y grid + labels
    var yt=spec.yTicks||[];
    yt.forEach(function(t){
      var v=typeof t==='object'?t.v:t,l=typeof t==='object'?t.l:fmt.by(yf,v);
      var y=Y(v);if(y<P.t-1||y>P.t+ih+1)return;
      back+='<line class="c-grid" x1="'+P.l+'" x2="'+(P.l+iw)+'" y1="'+y.toFixed(1)+'" y2="'+y.toFixed(1)+'"/>';
      if(l!=='')back+=txt(P.l-8,y+3.5,l,{anchor:'end'});
    });
    // x labels (thinned when crowded)
    var xt=spec.xTicks||[];
    if(xt.length){
      var lbls=xt.map(function(t){return {v:typeof t==='object'?t.v:t,l:typeof t==='object'?t.l:fmt.by(xf,typeof t==='object'?t.v:t)};});
      var maxW=0;lbls.forEach(function(t){maxW=Math.max(maxW,tw(t.l));});
      var every=1;while(every<lbls.length&&(iw/(lbls.length/every))<maxW+10)every++;
      lbls.forEach(function(t,i){
        if(i%every&&i!==lbls.length-1)return;
        if(i===lbls.length-1&&i%every&&(lbls.length-1)%every<every*0.6&&lbls.length>2)return;
        var x=spec.band?X(t.v):X(t.v);
        var a='middle';if(x-tw(t.l)/2<2)a='start';if(x+tw(t.l)/2>w-2)a='end';
        back+=txt(x,P.t+ih+18,t.l,{anchor:a});
      });
    }
    if(spec.baseline!==false&&!ylog&&yb[0]<=0&&yb[1]>=0)back+='<line class="c-axis" x1="'+P.l+'" x2="'+(P.l+iw)+'" y1="'+Y(0).toFixed(1)+'" y2="'+Y(0).toFixed(1)+'"/>';
    if(spec.yTitle)back+=txt(P.l-8>0?4:0,12,spec.yTitle,{cls:'c-lbl',tone:'text3'});
    if(spec.xTitle)back+=txt(P.l+iw,H-4,spec.xTitle,{anchor:'end',cls:'c-lbl',tone:'text3'});
    var hoverSeries=[];
    (spec.layers||[]).forEach(function(L,li){
      if(L.hide==='sm'&&sm)return;
      if(L.hide==='lg'&&!sm)return;
      var c=tone(L.tone),o='';
      switch(L.t){
      case 'zone':{
        var zx0=L.x0!=null?X(L.x0):P.l,zx1=L.x1!=null?X(L.x1):P.l+iw;
        var zy0=L.y1!=null?Y(L.y1):P.t,zy1=L.y0!=null?Y(L.y0):P.t+ih;
        back+='<rect x="'+Math.min(zx0,zx1).toFixed(1)+'" y="'+Math.min(zy0,zy1).toFixed(1)+'" width="'+Math.abs(zx1-zx0).toFixed(1)+'" height="'+Math.abs(zy1-zy0).toFixed(1)+'" style="fill:'+c+';fill-opacity:'+(L.op||.1)+'"/>';
        if(L.label)back+=txt(Math.min(zx0,zx1)+8,Math.min(zy0,zy1)+16,L.label,{cls:'c-lbl',tone:L.labelTone||L.tone});
        break;}
      case 'band':{
        var lo=L.lo.map(function(p){return [X(p[0]),Y(p[1])];}),hi=L.hi.map(function(p){return [X(p[0]),Y(p[1])];});
        mid+='<path class="c-anim" d="'+linePath(hi,L.curve)+'L'+lo.slice().reverse().map(function(q){return q[0].toFixed(1)+','+q[1].toFixed(1);}).join('L')+'Z" style="fill:'+c+';fill-opacity:'+(L.op||.14)+'"/>';
        break;}
      case 'line':{
        var pts=L.pts.map(function(p){return [X(p[0]),Y(p[1])];});
        if(!pts.length)break;
        var d=linePath(pts,L.curve,L.step);
        var stroke=c;
        if(L.tone==='grad'){
          defs+='<linearGradient id="'+id+'g'+li+'" x1="0" x2="1" y1="0" y2="0"><stop offset="0" style="stop-color:var(--accent)"/><stop offset="1" style="stop-color:var(--accent-b)"/></linearGradient>';
          stroke='url(#'+id+'g'+li+')';c=TONE.a;
        }
        if(L.area){
          var base=Y(L.areaTo!=null?L.areaTo:(ylog?yb[0]:Math.max(yb[0],Math.min(0,yb[1]))));
          defs+='<linearGradient id="'+id+'a'+li+'" x1="0" x2="0" y1="0" y2="1"><stop offset="0" style="stop-color:'+c+';stop-opacity:'+(L.areaOp||.22)+'"/><stop offset="1" style="stop-color:'+c+';stop-opacity:0"/></linearGradient>';
          mid+='<path class="c-anim" d="'+d+'L'+pts[pts.length-1][0].toFixed(1)+','+base.toFixed(1)+'L'+pts[0][0].toFixed(1)+','+base.toFixed(1)+'Z" style="fill:url(#'+id+'a'+li+')"/>';
        }
        mid+='<path class="c-anim" d="'+d+'" fill="none" style="stroke:'+stroke+'" stroke-width="'+(L.w||2)+'" stroke-linecap="round" stroke-linejoin="round"'+(L.dash?' stroke-dasharray="'+(L.dash===true?'5 5':L.dash)+'"':'')+(L.op?' opacity="'+L.op+'"':'')+'/>';
        if(L.dots)pts.forEach(function(q){mid+='<circle cx="'+q[0].toFixed(1)+'" cy="'+q[1].toFixed(1)+'" r="3.5" style="fill:'+c+';stroke:var(--bg);stroke-width:2"/>';});
        if(L.label){
          var e=pts[L.labelAt==='start'?0:pts.length-1],lt=L.label;
          var lx=e[0]+8,ly=e[1]+4+(L.labelDy||0),an='start';
          if(lx+tw(lt,12)>w-2){an='end';lx=e[0]-8;ly=e[1]+(L.labelDy!=null?L.labelDy:-10);}
          if(L.labelDx)lx+=L.labelDx;
          front+=txt(lx,ly,lt,{anchor:an,cls:'c-lbl',tone:L.labelTone||(L.tone==='grad'?'a':L.tone)});
        }
        if(L.name)hoverSeries.push({name:L.name,tone:c,pts:L.pts,fmt:L.fmt||yf});
        break;}
      case 'bars':{
        var bw=(L.bw||0.62)*iw/(xb[1]-xb[0]);bw=Math.min(bw,L.maxW||56);
        var y0=Y(L.base!=null?L.base:Math.max(yb[0],0));
        L.pts.forEach(function(p,i){
          var x=X(p[0]),y=Y(p[1]),tn=p[2]||(L.tone==='auto'?(p[1]>=0?'pos':'neg'):L.tone);
          var top=Math.min(y,y0),h=Math.max(Math.abs(y0-y),1);
          var dim=L.hi!=null&&[].concat(L.hi).indexOf(i)<0;
          var r=Math.min(4,bw/2,h);
          // rounded data end, square baseline end
          var up=y<=y0,x0=x-bw/2,x1=x+bw/2;
          var dd=up?('M'+x0.toFixed(1)+','+y0.toFixed(1)+'V'+(top+r).toFixed(1)+'Q'+x0.toFixed(1)+','+top.toFixed(1)+' '+(x0+r).toFixed(1)+','+top.toFixed(1)+'H'+(x1-r).toFixed(1)+'Q'+x1.toFixed(1)+','+top.toFixed(1)+' '+x1.toFixed(1)+','+(top+r).toFixed(1)+'V'+y0.toFixed(1)+'Z')
                   :('M'+x0.toFixed(1)+','+y0.toFixed(1)+'V'+(top+h-r).toFixed(1)+'Q'+x0.toFixed(1)+','+(top+h).toFixed(1)+' '+(x0+r).toFixed(1)+','+(top+h).toFixed(1)+'H'+(x1-r).toFixed(1)+'Q'+x1.toFixed(1)+','+(top+h).toFixed(1)+' '+x1.toFixed(1)+','+(top+h-r).toFixed(1)+'V'+y0.toFixed(1)+'Z');
          mid+='<path class="c-anim" d="'+dd+'" style="fill:'+tone(tn)+';opacity:'+(dim?.32:(L.op||.9))+'"/>';
          if(L.labels!==false&&!(L.labels==='lg'&&sm)){
            var lv=p[3]!=null?p[3]:fmt.by(L.fmt||yf,p[1]);
            front+=txt(x,up?top-7:top+h+14,lv,{anchor:'middle',cls:'c-val',tone:dim?'text3':'text'});
          }
        });
        if(L.name)hoverSeries.push({name:L.name,tone:c,pts:L.pts,fmt:L.fmt||yf,bars:true});
        break;}
      case 'candles':{
        var cw=Math.min((L.bw||0.6)*iw/(xb[1]-xb[0]),18);
        L.pts.forEach(function(p){
          var x=X(p[0]),up=p[4]>=p[1],cc=tone(up?(L.up||'pos'):(L.down||'neg'));
          var yo=Y(p[1]),yc=Y(p[4]);
          mid+='<line x1="'+x.toFixed(1)+'" x2="'+x.toFixed(1)+'" y1="'+Y(p[2]).toFixed(1)+'" y2="'+Y(p[3]).toFixed(1)+'" style="stroke:'+cc+'" stroke-width="1.5"/>';
          mid+='<rect x="'+(x-cw/2).toFixed(1)+'" y="'+Math.min(yo,yc).toFixed(1)+'" width="'+cw.toFixed(1)+'" height="'+Math.max(Math.abs(yc-yo),1.5).toFixed(1)+'" rx="1.5" style="fill:'+cc+'"/>';
        });
        break;}
      case 'hline':case 'vline':{
        var hz=L.t==='hline';
        var a1=hz?Y(L.y):X(L.x);
        var s0=hz?(L.x0!=null?X(L.x0):P.l):(L.y1!=null?Y(L.y1):P.t),s1=hz?(L.x1!=null?X(L.x1):P.l+iw):(L.y0!=null?Y(L.y0):P.t+ih);
        o=hz?'<line x1="'+s0.toFixed(1)+'" x2="'+s1.toFixed(1)+'" y1="'+a1.toFixed(1)+'" y2="'+a1.toFixed(1)+'"':'<line x1="'+a1.toFixed(1)+'" x2="'+a1.toFixed(1)+'" y1="'+s0.toFixed(1)+'" y2="'+s1.toFixed(1)+'"';
        mid+=o+' class="c-anim" style="stroke:'+c+'" stroke-width="'+(L.w||1.5)+'"'+(L.dash!==false?' stroke-dasharray="'+(typeof L.dash==='string'?L.dash:'5 5')+'"':'')+'/>';
        if(L.label){
          if(hz){var atEnd=L.labelPos!=='start';front+=txt(atEnd?s1:s0+2,a1+(L.labelBelow?15:-7),L.label,{anchor:atEnd?'end':'start',cls:'c-lbl',tone:L.labelTone||L.tone});}
          else front+=txt(a1+(L.labelLeft?-6:6),s0+12,L.label,{anchor:L.labelLeft?'end':'start',cls:'c-lbl',tone:L.labelTone||L.tone});
        }
        break;}
      case 'dot':{
        var dx2=X(L.x),dy2=Y(L.y);
        front+='<circle class="c-anim" cx="'+dx2.toFixed(1)+'" cy="'+dy2.toFixed(1)+'" r="'+((L.r||5)+2.5)+'" style="fill:var(--bg)"/><circle class="c-anim" cx="'+dx2.toFixed(1)+'" cy="'+dy2.toFixed(1)+'" r="'+(L.r||5)+'" style="fill:'+c+'"/>';
        if(L.label){
          var pos=L.lp||'t',tx=dx2,ty=dy2-14,ta='middle',lw=tw(L.label,12);
          if(pos==='b')ty=dy2+22;if(pos==='r'){tx=dx2+12;ty=dy2+4;ta='start';}if(pos==='l'){tx=dx2-12;ty=dy2+4;ta='end';}
          if(ta==='middle'){if(tx-lw/2<2){ta='start';tx=Math.max(2,dx2-8);}else if(tx+lw/2>w-2){ta='end';tx=Math.min(w-2,dx2+8);}}
          if(ta==='start'&&tx+lw>w-2){ta='end';tx=dx2-12;}
          if(ta==='end'&&tx-lw<2){ta='start';tx=dx2+12;}
          if(L.labelDx)tx+=L.labelDx;if(L.labelDy)ty+=L.labelDy;
          if(L.pill){
            var bx=ta==='middle'?tx-lw/2-8:ta==='start'?tx-8:tx-lw-8;
            front+='<rect class="c-pill" data-pill x="'+bx.toFixed(1)+'" y="'+(ty-14).toFixed(1)+'" width="'+(lw+16).toFixed(1)+'" height="21" rx="10.5"/>';
          }
          front+=txt(tx,ty,L.label,{anchor:ta,cls:'c-lbl',tone:L.labelTone||'text'});
        }
        break;}
      case 'arrow':{
        var ax0=X(L.from[0]),ay0=Y(L.from[1]),ax1=X(L.to[0]),ay1=Y(L.to[1]);
        var ang=Math.atan2(ay1-ay0,ax1-ax0),hl=7;
        front+='<line x1="'+ax0.toFixed(1)+'" y1="'+ay0.toFixed(1)+'" x2="'+ax1.toFixed(1)+'" y2="'+ay1.toFixed(1)+'" style="stroke:'+c+'" stroke-width="'+(L.w||1.5)+'" stroke-linecap="round"'+(L.dash?' stroke-dasharray="4 4"':'')+'/>';
        front+='<path d="M'+(ax1-hl*Math.cos(ang-0.45)).toFixed(1)+','+(ay1-hl*Math.sin(ang-0.45)).toFixed(1)+'L'+ax1.toFixed(1)+','+ay1.toFixed(1)+'L'+(ax1-hl*Math.cos(ang+0.45)).toFixed(1)+','+(ay1-hl*Math.sin(ang+0.45)).toFixed(1)+'" fill="none" style="stroke:'+c+'" stroke-width="'+(L.w||1.5)+'" stroke-linecap="round" stroke-linejoin="round"/>';
        if(L.label)front+=txt((ax0+ax1)/2+(L.labelDx||0),(ay0+ay1)/2+(L.labelDy!=null?L.labelDy:-8),L.label,{anchor:'middle',cls:'c-lbl',tone:L.labelTone||L.tone});
        break;}
      case 'bracket':{
        var bxp=X(L.x),by0=Y(L.y0),by1=Y(L.y1),side=L.side==='l'?-1:1;
        front+='<path d="M'+bxp.toFixed(1)+','+by0.toFixed(1)+'h'+(6*side)+'V'+by1.toFixed(1)+'h'+(-6*side)+'" fill="none" style="stroke:'+c+'" stroke-width="1.5"/>';
        if(L.label)front+=txt(bxp+12*side,(by0+by1)/2+4,L.label,{anchor:side>0?'start':'end',cls:'c-lbl',tone:L.labelTone||L.tone});
        break;}
      case 'text':{
        var tx2=L.px!=null?L.px:X(L.x),ty2=L.py!=null?L.py:Y(L.y);
        front+=txt(tx2,ty2,L.text,{anchor:L.anchor||'start',cls:L.mono?'c-val':(L.size==='l'?'c-big':'c-lbl'),tone:L.tone||'text2'});
        break;}
      }
    });
    var hoverLayer='';
    var hv=spec.hover!==false&&hoverSeries.length;
    if(hv){
      hoverLayer='<line class="c-cross" data-cross x1="0" x2="0" y1="'+P.t+'" y2="'+(P.t+ih)+'" style="opacity:0"/>';
      hoverSeries.forEach(function(s,i){if(!s.bars)hoverLayer+='<circle data-hd="'+i+'" r="4.5" cx="-20" cy="-20" style="fill:'+s.tone+';stroke:var(--bg);stroke-width:2;opacity:0"/>';});
      hoverLayer+='<rect class="c-hit" data-hit x="'+P.l+'" y="'+P.t+'" width="'+iw+'" height="'+ih+'"/>';
    }
    el.innerHTML='<svg viewBox="0 0 '+w+' '+H+'" width="'+w+'" height="'+H+'" role="img" aria-label="'+esc(spec.aria||el.getAttribute('aria-label')||'Chart')+'"><defs>'+defs+'</defs>'+back+mid+front+hoverLayer+'</svg>'+(hv?'<div class="crs-tip" aria-hidden="true"></div>':'');
    el.style.setProperty('--ch',H+'px');
    // fit label pills to the real text box
    $$('[data-pill]',el.firstChild).forEach(function(r){var t=r.nextElementSibling;if(!t||!t.getBBox)return;try{var bb=t.getBBox();if(bb.width){r.setAttribute('x',(bb.x-9).toFixed(1));r.setAttribute('width',(bb.width+18).toFixed(1));r.setAttribute('y',(bb.y-4).toFixed(1));r.setAttribute('height',(bb.height+8).toFixed(1));r.setAttribute('rx',((bb.height+8)/2).toFixed(1));}}catch(e){}});
    if(hv)bindHover(el,hoverSeries,X,Y,P,iw,w,spec,xb);
    if(!el.hasAttribute('data-ready'))W.requestAnimationFrame(function(){el.setAttribute('data-ready','');});
  }
  function bindHover(el,series,X,Y,P,iw,w,spec,xb){
    var svg=el.firstChild,hit=$('[data-hit]',svg),cross=$('[data-cross]',svg),tip=$('.crs-tip',el);
    var xs=series[0].pts.map(function(p){return p[0];});
    function show(ev){
      var r=svg.getBoundingClientRect();var mx=(ev.clientX-r.left)*(w/r.width);
      var best=0,bd=Infinity;xs.forEach(function(x,i){var d=Math.abs(X(x)-mx);if(d<bd){bd=d;best=i;}});
      var xv=xs[best],px=X(xv);
      cross.setAttribute('x1',px);cross.setAttribute('x2',px);cross.style.opacity=1;
      var html='<b>'+esc(spec.tipX?spec.tipX.replace('{x}',fmt.by(spec.xFmt||'n',xv)):fmt.by(spec.xFmt||'n',xv))+'</b>';
      series.forEach(function(s,i){
        var p=s.pts[best];if(!p)return;
        var dot=$('[data-hd="'+i+'"]',svg);if(dot){dot.setAttribute('cx',px);dot.setAttribute('cy',Y(p[1]));dot.style.opacity=1;}
        html+='<div><span><i style="--c:'+s.tone+'"></i>'+esc(s.name)+'</span><em>'+esc(p[3]!=null?p[3]:fmt.by(s.fmt,p[1]))+'</em></div>';
      });
      tip.innerHTML=html;tip.classList.add('is-on');
      var tw2=tip.offsetWidth,left=px*(r.width/w)+14;if(left+tw2>r.width)left=px*(r.width/w)-tw2-14;
      tip.style.left=Math.max(0,left)+'px';tip.style.top=Math.max(0,P.t-4)+'px';
    }
    function hide(){cross.style.opacity=0;tip.classList.remove('is-on');$$('[data-hd]',svg).forEach(function(d){d.style.opacity=0;});}
    hit.addEventListener('pointermove',show);hit.addEventListener('pointerdown',show);
    hit.addEventListener('pointerleave',hide);
  }
  TFC.draw=draw;
  /* Boot-time draws (static charts, the first run of every lab, the web-font
     redraw) are queued and time-sliced (~16 ms per task), so a page with many
     charts never blocks the main thread in one long task. Once the queue has
     drained, draws run synchronously again (inside the lab's rAF). */
  var Q=[],qOn=false,booting=true;
  function qRun(){
    var t0=Date.now();
    while(Q.length){var j=Q.shift();try{j();}catch(e){if(W.console)console.error(e);}if(Date.now()-t0>16)break;}
    if(Q.length)setTimeout(qRun,0);else{qOn=false;booting=false;}
  }
  function later(fn){Q.push(fn);if(!qOn){qOn=true;setTimeout(qRun,0);}}
  function drawSoon(el,spec,queue){
    if(!el||!spec)return;
    if(!queue&&!booting&&!qOn){draw(el,spec);return;}
    el._spec=spec;if(el._q)return;el._q=1;
    later(function(){el._q=0;draw(el,el._spec);});
  }
  var RO=W.ResizeObserver?new ResizeObserver(function(es){es.forEach(function(e){var el=e.target;if(el._spec&&Math.abs(Math.floor(el.clientWidth)-(el._w||0))>1)draw(el,el._spec);});}):null;
  TFC.observe=function(el){if(RO)RO.observe(el);else W.addEventListener('resize',function(){if(el._spec)draw(el,el._spec);});};
  function initCharts(){
    $$('[data-chart]').forEach(function(el){
      var raw=el.getAttribute('data-chart'),sc=$('script[type="application/json"]',el);
      var spec=null;
      try{spec=JSON.parse(sc?sc.textContent:raw);}catch(e){if(W.console)console.warn('[courses] bad chart spec',el,e);}
      if(!el.hasAttribute('role')){el.setAttribute('role','img');}
      if(spec){if(spec.aria&&!el.getAttribute('aria-label'))el.setAttribute('aria-label',spec.aria);drawSoon(el,spec);}
      TFC.observe(el);
    });
    if(D.fonts&&D.fonts.ready)D.fonts.ready.then(function(){$$('.crs-chart').forEach(function(el){if(el._spec)drawSoon(el,el._spec,1);});});
  }

  /* ── SEGMENTED CONTROLS ── .crs-seg > button[data-value]; arrow keys move */
  function wireSeg(seg,onChange){
    if(seg._wired)return;seg._wired=true;
    var bs=$$('button',seg);
    if(!seg.hasAttribute('role'))seg.setAttribute('role','group');
    function pick(b,focus){bs.forEach(function(x){x.setAttribute('aria-pressed',x===b?'true':'false');});if(focus)b.focus();if(onChange)onChange(b);}
    bs.forEach(function(b,i){
      b.type='button';
      if(!b.hasAttribute('aria-pressed'))b.setAttribute('aria-pressed','false');
      b.addEventListener('click',function(){pick(b);});
      b.addEventListener('keydown',function(e){
        var j=e.key==='ArrowRight'||e.key==='ArrowDown'?i+1:e.key==='ArrowLeft'||e.key==='ArrowUp'?i-1:null;
        if(j==null)return;e.preventDefault();pick(bs[(j+bs.length)%bs.length],true);
      });
    });
    if(!$('[aria-pressed="true"]',seg)&&bs[0])bs[0].setAttribute('aria-pressed','true');
  }
  /* [data-switch] seg: each button has aria-controls="paneId"; panes toggle hidden */
  function initSwitches(){
    $$('[data-switch]').forEach(function(seg){
      function apply(){$$('button',seg).forEach(function(b){var p=D.getElementById(b.getAttribute('aria-controls'));if(p){p.hidden=b.getAttribute('aria-pressed')!=='true';if(!p.hidden)$$('[data-chart]',p).forEach(function(c){if(c._spec)draw(c,c._spec);});}});}
      wireSeg(seg,apply);apply();
    });
  }

  /* ── LAB ENGINE ─────────────────────────────────────────
     TFC.lab(rootOrSelector, compute). Collects every named <input>/<select>
     and every [data-seg="name"] group inside root into a values object,
     auto-writes formatted values to [data-o="name"] when the input has
     data-fmt, then calls compute(values, api) on load and on every change
     (rAF-throttled). api = {out(key,text), el(key), draw(selector,spec), root}. */
  function parseVal(v){return v!==''&&!isNaN(v)?parseFloat(v):v;}
  TFC.lab=function(root,compute){
    if(typeof root==='string')root=$(root);
    if(!root)return null;
    var inputs=$$('input[name],select[name]',root),segs=$$('[data-seg]',root);
    function fill(i){if(i.type!=='range')return;var mn=+i.min||0,mx=+i.max||100;i.style.setProperty('--p',((i.value-mn)/(mx-mn)*100)+'%');}
    function out(key,text){$$('[data-o="'+key+'"]',root).forEach(function(e){e.textContent=text;});}
    var api={root:root,out:out,el:function(k){return $('[data-o="'+k+'"]',root);},draw:function(sel,spec){var el=typeof sel==='string'?$(sel,root):sel;if(el){if(!el._obs){el._obs=1;TFC.observe(el);}drawSoon(el,spec);}}};
    function vals(){
      var v={};
      inputs.forEach(function(i){v[i.name]=(i.type==='range'||i.type==='number')?parseFloat(i.value):i.value;});
      segs.forEach(function(s){var on=$('[aria-pressed="true"]',s);v[s.getAttribute('data-seg')]=on?parseVal(on.getAttribute('data-value')):null;});
      return v;
    }
    var pending=false;
    function run(){
      pending=false;
      var v=vals();
      inputs.forEach(function(i){fill(i);var f=i.getAttribute('data-fmt');if(f){var t=fmt.by(f,v[i.name]);out(i.name,t);i.setAttribute('aria-valuetext',t);}});
      if(compute)compute(v,api);
    }
    function schedule(){if(!pending){pending=true;W.requestAnimationFrame(run);}}
    inputs.forEach(function(i){i.addEventListener('input',schedule);i.addEventListener('change',schedule);});
    segs.forEach(function(s){wireSeg(s,schedule);});
    run();
    return {run:run,values:vals};
  };

  /* ── QUIZ ── [data-quiz] containing <script type="application/json">
     {"pass":3,"questions":[{"q":"...","options":["..."],"answer":1,"why":"..."}]} */
  function initQuiz(){
    $$('[data-quiz]').forEach(function(box){
      var sc=$('script[type="application/json"]',box),data;
      try{data=JSON.parse(sc.textContent);}catch(e){if(W.console)console.warn('[courses] bad quiz json',e);return;}
      var Q=data.questions||[],need=data.pass||Q.length;
      var host=D.createElement('div');box.appendChild(host);
      var answers;
      function render(){
        answers=Q.map(function(){return null;});
        var h='';
        Q.forEach(function(q,qi){
          h+='<fieldset class="crs-q" data-q="'+qi+'"><legend><span class="crs-q-n">Question '+(qi+1)+' of '+Q.length+'</span><span class="crs-q-t">'+esc(q.q)+'</span></legend><div class="crs-opts">';
          q.options.forEach(function(o,oi){h+='<button type="button" class="crs-opt" data-o="'+oi+'"><span class="crs-opt-k">'+String.fromCharCode(65+oi)+'</span><span>'+esc(o)+'</span></button>';});
          h+='</div><div class="crs-why" data-why hidden aria-live="polite"></div></fieldset>';
        });
        h+='<div class="crs-quiz-foot" data-foot><div class="crs-score"><b data-score>0/'+Q.length+'</b><span data-msg>Answer all '+Q.length+' to finish the course.</span></div><div class="crs-actions" data-foot-actions></div></div>';
        host.innerHTML=h;
        $$('.crs-q',host).forEach(function(fs){
          var qi=+fs.getAttribute('data-q');
          $$('.crs-opt',fs).forEach(function(b){b.addEventListener('click',function(){answer(fs,qi,+b.getAttribute('data-o'));});});
        });
      }
      function answer(fs,qi,oi){
        if(answers[qi]!=null)return;
        var q=Q[qi],ok=oi===q.answer;answers[qi]=ok;
        $$('.crs-opt',fs).forEach(function(b){
          var i=+b.getAttribute('data-o');b.disabled=true;
          if(i===q.answer){b.classList.add('is-correct');$('.crs-opt-k',b).innerHTML=ico('check');}
          else if(i===oi){b.classList.add('is-wrong');$('.crs-opt-k',b).innerHTML=ico('x');}
          else b.classList.add('is-dim');
        });
        var why=$('[data-why]',fs);why.hidden=false;why.className='crs-why '+(ok?'is-pos':'is-neg');
        var extra=(!ok&&q.wrong&&q.wrong[oi])?' '+q.wrong[oi]:'';
        why.innerHTML=ico(ok?'check':'x')+'<span><b>'+(ok?'Correct.':'Not quite.')+'</b> '+esc((q.why||'')+extra)+'</span>';
        score();
      }
      function score(){
        var n=0,doneN=0;answers.forEach(function(a){if(a!=null)doneN++;if(a)n++;});
        $('[data-score]',host).textContent=n+'/'+Q.length;
        if(doneN<Q.length)return;
        var foot=$('[data-foot]',host),msg=$('[data-msg]',host),acts=$('[data-foot-actions]',host);
        if(n>=need){
          foot.classList.add('is-pass');msg.textContent='Passed. Course marked as complete.';
          TFC.setDone(true);
          var nx=nextCourse();
          acts.innerHTML=nx?'<a class="btn btn-primary" href="'+nx.url+'">Next: '+esc(nx.title)+ico('arrowR')+'</a>':(TFC.fromApp?'<a class="btn btn-primary" href="/app.html#courses">Back to journal':'<a class="btn btn-primary" href="/courses/">All courses')+ico('arrowR')+'</a>';
        }else{
          msg.textContent=n+' of '+Q.length+' right. Review and try again: you need '+need+'/'+Q.length+'.';
          acts.innerHTML='<button type="button" class="btn btn-ghost" data-retry>'+ico('retry')+'Try again</button>';
          $('[data-retry]',acts).addEventListener('click',function(){render();var f=$('.crs-opt',host);if(f)f.focus();});
        }
      }
      render();
    });
  }

  /* ── PREV / NEXT ── [data-course-pager] */
  function idxOf(slug){for(var i=0;i<LIST.length;i++)if(LIST[i].slug===slug)return i;return -1;}
  function nextCourse(){var i=idxOf(SLUG);return i>-1&&i<LIST.length-1?LIST[i+1]:null;}
  function pgCard(c,kind){
    return '<a class="crs-pg is-'+kind+'" href="'+c.url+'"><span class="crs-pg-thumb" aria-hidden="true">'+TF.coverSvg(c,' ')+'</span><span><small>'+(kind==='next'?'Next':'Previous')+' · Course '+pad2(c.n)+'</small><b>'+esc(c.title)+'</b><span>'+esc(c.tag)+' · '+esc(c.level)+' · '+c.min+' min</span></span></a>';
  }
  function hubCard(kind){
    var mins=0;LIST.forEach(function(c){mins+=c.min;});
    var grid='<svg viewBox="0 0 320 200" aria-hidden="true">';
    for(var r=0;r<2;r++)for(var c=0;c<5;c++)grid+='<rect class="cv-tile" x="'+(40+c*50)+'" y="'+(52+r*52)+'" width="40" height="40" rx="9"/>';
    grid+='<rect class="cv-fa" x="40" y="52" width="40" height="40" rx="9"/></svg>';
    return '<a class="crs-pg is-'+kind+'" href="/courses/" data-app-back><span class="crs-pg-thumb" aria-hidden="true">'+grid+'</span><span><small>'+(kind==='next'?'Finished the series':'Overview')+'</small><b data-app-back-label>All courses</b><span>'+LIST.length+' courses · '+mins+' min</span></span></a>';
  }
  function initPager(){
    $$('[data-course-pager]').forEach(function(el){
      var i=idxOf(SLUG);if(i<0)return;
      var h='';
      h+=i>0?pgCard(LIST[i-1],'prev'):hubCard('prev');
      h+=i<LIST.length-1?pgCard(LIST[i+1],'next'):hubCard('next');
      el.innerHTML=h;
    });
  }

  /* ── HUB ── [data-hub]: cards li[data-slug], filters [data-filter], progress */
  function hubProgress(){
    var hub=$('[data-hub]');if(!hub)return;
    var done=TF.done(),total=LIST.length,n=0;
    LIST.forEach(function(c){if(done.indexOf(c.slug)>-1)n++;});
    $$('[data-progress-count]').forEach(function(e){e.textContent=n;});
    $$('[data-progress-total]').forEach(function(e){e.textContent=total;});
    var ring=$('[data-progress-ring]');
    if(ring){var C=2*Math.PI*ring.r.baseVal.value;ring.style.strokeDasharray=C.toFixed(2);ring.style.strokeDashoffset=(C*(1-n/total)).toFixed(2);}
    var msg=$('[data-progress-msg]');
    var firstOpen=null;LIST.forEach(function(c){if(!firstOpen&&done.indexOf(c.slug)<0)firstOpen=c;});
    if(msg)msg.textContent=n===0?'Start with Course 01. Each one takes about 6 minutes.':n===total?'All '+total+' done. Revisit any course whenever you need it.':'Next up: '+firstOpen.title+'.';
    $$('[data-path] a').forEach(function(a){var s=a.getAttribute('data-slug');a.classList.toggle('is-done',done.indexOf(s)>-1);a.classList.toggle('is-next',!!firstOpen&&firstOpen.slug===s);});
    var cta=$('[data-continue]');
    if(cta&&firstOpen&&n>0){cta.setAttribute('href',firstOpen.url);var l=$('span',cta);if(l)l.textContent='Continue: Course '+pad2(firstOpen.n);}
    $$('[data-slug]',hub).forEach(function(li){
      if(li.tagName!=='LI')return;
      var on=done.indexOf(li.getAttribute('data-slug'))>-1,card=$('.crs-card',li);
      if(card){card.classList.toggle('is-done',on);var st=$('[data-card-status]',card);if(st)st.textContent=on?'Review':'Start';}
    });
  }
  function initHub(){
    var hub=$('[data-hub]');if(!hub)return;
    hubProgress();
    var chips=$$('[data-filter]');
    chips.forEach(function(ch){
      ch.addEventListener('click',function(){
        var f=ch.getAttribute('data-filter');
        chips.forEach(function(x){x.setAttribute('aria-pressed',x===ch?'true':'false');});
        var shown=0;var g=$('.crs-grid',hub);if(g)g.classList.toggle('is-filtered',f!=='all');
        $$('li[data-tag]',hub).forEach(function(li){var show=f==='all'||li.getAttribute('data-tag')===f;li.hidden=!show;if(show)shown++;});
        var live=$('[data-filter-live]');if(live)live.textContent=shown+' course'+(shown===1?'':'s')+' shown';
      });
    });
  }

  /* ── SCROLL REVEAL ── [data-reveal] (needs html.js set in <head>) */
  function initReveal(){
    var els=$$('[data-reveal]');
    if(RM||!('IntersectionObserver' in W)){els.forEach(function(e){e.classList.add('is-in');});return;}
    var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('is-in');io.unobserve(e.target);}});},{rootMargin:'0px 0px -8% 0px',threshold:0.04});
    els.forEach(function(e){io.observe(e);});
  }

  /* ── ACCOUNT SYNC ── signed-in journal users (app.html sets tf_cloud_uid)
     get their progress merged with Firestore by /assets/courses-sync.js. */
  function initSync(){
    W.addEventListener('tf:courses-synced',function(){syncDone();hubProgress();});
    var on=false;try{on=!!localStorage.getItem('tf_cloud_uid');}catch(e){}
    if(on&&TF.merge)import('/assets/courses-sync.js').catch(function(){});
  }

  function boot(){
    initPager();initAppBack();initCovers();initDone();initRail();initSwitches();initCharts();initQuiz();initHub();initReveal();initSync();
    D.dispatchEvent(new CustomEvent('tfc:ready'));
  }
  TFC.ready=function(fn){if(TFC._booted)fn();else D.addEventListener('tfc:ready',fn);};
  D.addEventListener('tfc:ready',function(){TFC._booted=true;});
  if(D.readyState==='loading')D.addEventListener('DOMContentLoaded',boot);else boot();
})();
