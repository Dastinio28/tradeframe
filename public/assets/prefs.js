/* Tradeframe account preferences — sync logic shared by app.html (and tests).
   Every synced preference keeps living in its own localStorage key (so the
   <head> theme bootstrap and all readers are unchanged). The account copy is
   users/{uid}.prefs = { prefKey: { v: string|null, t: ms } }, newest stamp
   wins per key. Local stamps live in localStorage "tf_prefs_t" ({prefKey: ms}).
   v === null means "removed". Only whitelisted keys, strings <= 2000 chars,
   at most 60 keys per account; anything else stays purely local.
   tfPrefs.set(lsKey, value|null) : write + stamp + 'tf:prefs-local' event.
   tfPrefs.merge(remote)          : -> {push:{pk:{v,t}}, changed:[pk]}, applies
                                    newer remote values to localStorage and
                                    fires 'tf:prefs-synced'.
   tfPrefs.clear()                : sign-out: drop every synced key + stamps. */
(function(){
  var STAMPS='tf_prefs_t', MAX_KEYS=60, MAX_LEN=2000;
  var ID=/^[A-Za-z0-9_-]{1,64}$/, SLOT=/^[a-z]{1,20}$/, UID=/^[A-Za-z0-9]{20,40}$/;
  var uid=null;
  function num(v){return /^\d{1,16}(\.\d+)?$/.test(v);}
  function flag(v){return typeof v==='string'&&v.length>0&&v.length<=10;}
  function flag01(v){return v==='0'||v==='1';}
  // Fixed keys: pref key -> localStorage key (+ value check).
  var FIXED=[
    {pk:'theme',ls:'tf_theme',ok:function(v){return v==='light'||v==='dark';}},
    {pk:'nav',ls:'tj_nav_prefs',ok:function(v){try{var o=JSON.parse(v);return !!o&&typeof o==='object'&&!Array.isArray(o);}catch(e){return false;}}},
    {pk:'hidePartners',ls:'tf_partners_hide',ok:num},
    {pk:'hideTv',ls:'tf_tv_promo_hide',ok:num},
    {pk:'hideVps',ls:'tf_vps_promo_hide',ok:num},
    {pk:'kbHint',ls:'tf_kb_hint',ok:flag},
    {pk:'hideWick',ls:'tf_wick_hide',ok:flag01},
    {pk:'installNudge',ls:'tf_install_nudge',ok:function(v){return v==='never'||num(v);}}
  ];
  // Prefixed keys: one pref per account / ad slot / user.
  var PREFIXED=[
    {p:'ad_',ls:'tf_ad_hide_',re:SLOT,ok:num},
    {p:'exp_',ls:'tf_exp_milestone_armed_',re:ID,ok:flag01,not:'default'},
    {p:'pt_',ls:'tf_profit_target_armed_',re:ID,ok:flag01,not:'default'},
    {p:'sk_',ls:'tf_acct_setup_skip_',re:ID,ok:flag,not:'default'},
    {p:'rs_',ls:'tf_ref_seen_',re:UID,ok:num,uid:true}
  ];

  function prefixed(s,field,pfield){
    for(var i=0;i<PREFIXED.length;i++){
      var f=PREFIXED[i];
      if(s.indexOf(f[field])!==0)continue;
      var id=s.slice(f[field].length);
      if(!f.re.test(id)||id===f.not)return null;
      if(f.uid&&uid&&id!==uid)return null;
      return {other:f[pfield]+id,ok:f.ok};
    }
    return null;
  }
  // lsKey -> {pk, ok} or null
  function byLs(ls){
    if(typeof ls!=='string')return null;
    for(var i=0;i<FIXED.length;i++)if(FIXED[i].ls===ls)return {pk:FIXED[i].pk,ok:FIXED[i].ok};
    var r=prefixed(ls,'ls','p');
    return r?{pk:r.other,ok:r.ok}:null;
  }
  // pk -> {ls, ok} or null
  function byPk(pk){
    if(typeof pk!=='string'||pk.length>100)return null;
    for(var i=0;i<FIXED.length;i++)if(FIXED[i].pk===pk)return {ls:FIXED[i].ls,ok:FIXED[i].ok};
    var r=prefixed(pk,'p','ls');
    return r?{ls:r.other,ok:r.ok}:null;
  }
  function readStamps(){
    try{var o=JSON.parse(localStorage.getItem(STAMPS)||'{}');return o&&typeof o==='object'&&!Array.isArray(o)?o:{};}catch(e){return {};}
  }
  function writeStamps(o){try{localStorage.setItem(STAMPS,JSON.stringify(o));}catch(e){}}
  function readLs(ls){try{return localStorage.getItem(ls);}catch(e){return null;}}
  function fire(name,detail){
    try{if(typeof window.dispatchEvent==='function'&&typeof window.CustomEvent==='function')window.dispatchEvent(new window.CustomEvent(name,{detail:detail}));}catch(e){}
  }
  function validEntry(e){
    return !!e&&typeof e==='object'&&typeof e.t==='number'&&isFinite(e.t)&&e.t>=0&&(e.v===null||typeof e.v==='string');
  }

  var api={
    setUid:function(u){uid=(typeof u==='string'&&UID.test(u))?u:null;},
    isSynced:function(ls){return !!byLs(ls);},
    prefKey:function(ls){var m=byLs(ls);return m?m.pk:null;},
    // Write (or remove with null) a localStorage key; synced keys are stamped.
    set:function(ls,value){
      var m=byLs(ls);
      var v=(value===null||value===undefined)?null:String(value);
      try{if(v===null)localStorage.removeItem(ls);else localStorage.setItem(ls,v);}catch(e){}
      if(!m)return;
      if(v!==null&&(v.length>MAX_LEN||!m.ok(v)))return;
      var st=readStamps(),t=Date.now();
      st[m.pk]=t;writeStamps(st);
      fire('tf:prefs-local',{key:m.pk,entry:{v:v,t:t}});
    },
    merge:function(remote){
      remote=(remote&&typeof remote==='object'&&!Array.isArray(remote))?remote:{};
      var st=readStamps(),push={},changed=[],i,remoteCount=0;
      var rk=Object.keys(remote);
      for(i=0;i<rk.length;i++)if(validEntry(remote[rk[i]]))remoteCount++;
      // Candidates: everything remote + every synced key held locally + stamps.
      var seen={},cand=[];
      function add(k){if(!seen[k]){seen[k]=1;cand.push(k);}}
      rk.forEach(add);
      try{
        for(i=0;i<localStorage.length;i++){
          var lk=localStorage.key(i),mm=lk&&byLs(lk);
          if(mm)add(mm.pk);
        }
      }catch(e2){}
      Object.keys(st).forEach(add);
      var dirty=false;
      cand.forEach(function(k){
        var m=byPk(k);if(!m)return;
        var e=remote[k];e=validEntry(e)?e:null;
        if(e&&e.v!==null&&(e.v.length>MAX_LEN||!m.ok(e.v)))e=null;
        var lv=readLs(m.ls),hasStamp=typeof st[k]==='number',ls=hasStamp?st[k]:0;
        if(e){
          var remoteWins=e.t>ls||(!hasStamp&&lv===null&&e.v!==null);
          if(remoteWins){
            if(e.v!==lv){
              try{if(e.v===null)localStorage.removeItem(m.ls);else localStorage.setItem(m.ls,e.v);}catch(e3){}
              changed.push(k);
            }
            if(st[k]!==e.t){st[k]=e.t;dirty=true;}
          }else if(ls>e.t){
            push[k]={v:lv,t:ls};
          }
        }else if(lv!==null||hasStamp){
          // Unknown remotely: push what we hold (legacy values go with t:0).
          if(remoteCount<MAX_KEYS){push[k]={v:lv,t:ls};remoteCount++;}
        }
      });
      if(dirty)writeStamps(st);
      if(changed.length)fire('tf:prefs-synced',{changed:changed});
      return {push:push,changed:changed};
    },
    // Sign-out: forget everything account-bound.
    clear:function(){
      try{
        var del=[];
        for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k&&byLs(k))del.push(k);}
        del.forEach(function(k){localStorage.removeItem(k);});
        localStorage.removeItem(STAMPS);
      }catch(e){}
    },
    MAX_KEYS:MAX_KEYS
  };
  window.tfPrefs=api;
})();
