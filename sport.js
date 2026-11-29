/* ================================================================
   Page "Mon sport" : circuit du jour, illustré, adapté à chaque enfant.
   Réglages : children.js (champ "sport"), modifiables par les parents
   dans la page Réglages (base, /config/<enfant>/sport) : un exercice du circuit
   réglé au temps fait apparaître « Lancer le circuit », un chrono qui enchaîne
   exercices, pauses et tours. JavaScript ancien (ES5).
   ================================================================ */
(function(){
  "use strict";

  var C=window.Chores, S=window.Sync;
  var kid=(C.qs("kid")||"");
  if(!window.CHILDREN[kid]){ document.getElementById("steps").innerHTML="<p>Enfant inconnu.</p>"; return; }
  // Réglages des parents : la copie gardée sur l'appareil tout de suite, puis la base en direct
  var sportSig="";
  function sportOf(c){ return JSON.stringify([c.sport, c.sportWeights, c.sportNotes]); }
  // Au plus un rechargement par minute : si l'appareil ne peut rien garder (stockage plein), pas de rechargement sans fin
  function mayReload(){
    try{
      var k="maison:sport:reload", last=parseInt(sessionStorage.getItem(k)||"0",10)||0;
      if(Date.now()-last<60000) return false;
      sessionStorage.setItem(k, String(Date.now()));
      return sessionStorage.getItem(k)!==null;
    }catch(e){ return false; }
  }
  if(S && S.enabled && S.account() && !C.qs("date")){
    S.watch([], [], function(){
      // les parents viennent de changer le sport : on recharge la page, sauf pendant un chrono
      if(sportSig && sportOf(C.kidCfg(window.CHILDREN[kid]))!==sportSig && !tick && mayReload()) location.reload();
    }, ["config"]);
  }
  var cfg=C.kidCfg(window.CHILDREN[kid]);
  sportSig=sportOf(cfg);
  var sp=cfg.sport||{};
  var today=C.now();
  var DAY=C.dateKey(today);
  var COLOR=cfg.color||"#5b8def";

  // retour : seulement une page .html du site
  var backRaw=C.qs("back")||"";
  var back=/^[A-Za-z0-9_.\-]+\.html(\?[A-Za-z0-9_=&:%.\-]*)?$/.test(backRaw)?backRaw:"index.html";
  document.getElementById("back").onclick=function(){ location.href=back; };
  document.getElementById("head").style.background=cfg.gradient;
  document.getElementById("title").textContent="Mon sport — "+cfg.name;
  document.title="Mon sport — "+cfg.name;

  // ---- Dessins (bonshommes) : chaque pose = tête + lignes ----
  var POSES={
    abdos:[
      {head:[22,62], lines:[[[30,70],[62,84]],[[30,70],[30,87],[46,87]],[[62,84],[95,90]]]},
      {head:[22,62], lines:[[[30,70],[62,84]],[[30,70],[30,87],[46,87]],[[62,84],[88,48]]]}
    ],
    biceps:[
      {head:[50,20], lines:[[[50,30],[50,62]],[[48,62],[46,92]],[[52,62],[54,92]],[[50,34],[50,48],[50,60]]], w:[[50,63]]},
      {head:[50,20], lines:[[[50,30],[50,62]],[[48,62],[46,92]],[[52,62],[54,92]],[[50,34],[50,48],[64,40]]], w:[[66,38]]}
    ],
    squats:[
      {head:[50,20], lines:[[[50,30],[50,62]],[[48,62],[46,92]],[[52,62],[54,92]],[[50,34],[66,36]]], w:[[68,36]]},
      {head:[40,36], lines:[[[44,44],[30,66]],[[30,66],[56,66],[56,92]],[[44,46],[66,48]]], w:[[68,48]]}
    ],
    epaules:[
      {head:[50,22], lines:[[[50,31],[50,62]],[[50,62],[40,92]],[[50,62],[60,92]],[[50,34],[40,62]],[[50,34],[60,62]]], w:[[40,64],[60,64]]},
      {head:[50,22], lines:[[[50,31],[50,62]],[[50,62],[40,92]],[[50,62],[60,92]],[[50,34],[20,34]],[[50,34],[80,34]]], w:[[18,34],[82,34]]}
    ],
    planche:[
      {head:[14,62], lines:[[[22,66],[56,76],[90,88]],[[24,68],[24,88],[40,88]]]}
    ],
    jumping:[
      {head:[50,22], lines:[[[50,31],[50,62]],[[50,62],[46,92]],[[50,62],[54,92]],[[50,34],[42,50],[42,62]],[[50,34],[58,50],[58,62]]]},
      {head:[50,22], lines:[[[50,31],[50,62]],[[50,62],[30,92]],[[50,62],[70,92]],[[50,34],[36,20],[28,6]],[[50,34],[64,20],[72,6]]]}
    ]
  };
  function path(pts){
    var d="", i;
    for(i=0;i<pts.length;i++) d+=(i?"L":"M")+pts[i][0]+" "+pts[i][1];
    return '<path d="'+d+'" fill="none" stroke="'+COLOR+'" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  function frame(p,wt){
    var s='<svg viewBox="0 0 100 100"><line x1="4" y1="95" x2="96" y2="95" stroke="#cfd9e8" stroke-width="3" stroke-linecap="round"/>', i;
    for(i=0;i<p.lines.length;i++) s+=path(p.lines[i]);
    s+='<circle cx="'+p.head[0]+'" cy="'+p.head[1]+'" r="8" fill="'+COLOR+'"/>';
    if(wt && p.w){
      var r=/kettlebell|boule/i.test(wt)?8:6;
      for(i=0;i<p.w.length;i++) s+='<circle cx="'+p.w[i][0]+'" cy="'+p.w[i][1]+'" r="'+r+'" fill="#5b6b86" stroke="#fff" stroke-width="1.5"/>';
    }
    return s+'</svg>';
  }
  function frames(key,wt){
    var arr=POSES[key], html='<div class="frames'+(arr.length===1?' single':'')+'">', i;
    for(i=0;i<arr.length;i++){ if(i>0) html+='<span class="arrow">⇄</span>'; html+=frame(arr[i],wt); }
    return html+'</div>';
  }

  // ---- Mémorisation des étapes cochées (par enfant et par jour) ----
  function key(k){ return "sport:"+kid+":"+DAY+":"+k; }
  function get(k){ try{ return localStorage.getItem(key(k))==="1"; }catch(e){ return false; } }
  function set(k,v){ try{ if(v) localStorage.setItem(key(k),"1"); else localStorage.removeItem(key(k)); }catch(e){} }

  var ids=[];
  function chips(prefix,count,label){
    var h='<div class="chips">', i;
    for(i=1;i<=count;i++){
      var id=prefix+i; ids.push(id);
      h+='<div class="chip2'+(get(id)?' on':'')+'" data-id="'+id+'">'+label+' '+i+'</div>';
    }
    return h+'</div>';
  }
  var DESC={abdos:"Allongé sur les coudes, je lève les jambes tendues", epaules:"Bras tendus, je les lève sur les côtés jusqu'à hauteur des épaules"};
  var WT=cfg.sportWeights||{}, WN=cfg.sportNotes||{};
  function exo(name,k,nb){
    var w=WT[k]||"";
    return '<div class="exo"><div class="in">'+frames(k,w)+'<div class="nm">'+name+'</div><div class="nb">'+nb+'</div>'+
      (DESC[k]?'<div class="wn">'+DESC[k]+'</div>':'')+(w?'<div class="wt">🏋️ '+C.esc(w)+'</div>':(DESC[k]?'':'<div class="wt">Sans poids</div>'))+(WN[k]?'<div class="wn">'+C.esc(WN[k])+'</div>':'')+'</div></div>';
  }

  // ---- Page ----
  function num(v,d){ return (typeof v==="number" && !isNaN(v))?v:d; }   // une pause de 0 s reste 0 s
  var reps=num(sp.reps,10), rounds=num(sp.rounds,5);
  var pSets=num(sp.plankSets,3), pSec=num(sp.plankSec,45), pPause=num(sp.plankPause,30);
  var jSets=num(sp.jjSets,3), jReps=num(sp.jjReps,10), jPause=num(sp.jjPause,60);
  function fois(n){ return n+" fois"; }
  function dur(sec){   // 45 s · 1 min · 1 min 15 s
    if(sec<60) return sec+" s";
    var m=Math.floor(sec/60), s=sec%60;
    return m+" min"+(s?" "+s+" s":"");
  }

  // Circuit : chaque exercice en répétitions, ou au temps (réglages des parents) ; s'il y en a un au temps, le chrono enchaîne tout
  var T=sp.t||{}, exPause=num(sp.exPause,10), roundPause=num(sp.roundPause,30);
  var EXO_ORDER=[["Abdos","abdos"],["Biceps","biceps"],["Squats","squats"],["Épaules","epaules"]];
  function exoSec(k){ var v=T[k]; return (typeof v==="number" && v>0)?v:0; }
  var timedCircuit=EXO_ORDER.some(function(p){ return exoSec(p[1])>0; });
  var mixed=timedCircuit && EXO_ORDER.some(function(p){ return !exoSec(p[1]); });
  function exoAmount(k){ return exoSec(k)?dur(exoSec(k)):fois(reps); }

  var html='';
  html+='<div class="step"><h2>1 · Le circuit : '+rounds+' tour'+(rounds>1?'s':'')+'</h2>'+
    '<p class="what">'+(timedCircuit
      ? 'Je lance le circuit : le chrono enchaîne les exercices'+(exPause>0?' (avec '+dur(exPause)+' pour changer d\'exercice)':'')+
        (rounds>1&&roundPause>0?', '+dur(roundPause)+' de pause entre deux tours':'')+', et coche chaque tour.'+
        (mixed?' Pour un exercice en répétitions, j\'appuie sur « C\'est fait » quand j\'ai fini.':'')
      : 'Chaque exercice '+fois(reps)+', puis je recommence. Je coche chaque tour terminé.')+'</p>'+
    '<div class="exos">'+EXO_ORDER.map(function(p){ return exo(p[0],p[1],exoAmount(p[1])); }).join("")+'</div>'+
    (timedCircuit?'<div class="btns"><button class="tbtn" id="circuitGo">▶ Lancer le circuit</button></div>'+
      '<div class="timer" id="timerCircuit"><div class="lbl"></div><div class="big"></div><div class="nx"></div><button class="okb">✓ C\'est fait</button><button class="stop">■ Arrêter</button></div>':'')+
    chips("round",rounds,"Tour")+'</div>';

  html+='<div class="rest">😮‍💨 Pause · je bois un peu d\'eau</div>';

  html+='<div class="step"><h2>2 · La planche : '+pSets+' × '+dur(pSec)+'</h2>'+
    '<p class="what">'+pSets+' planche'+(pSets>1?'s':'')+' de '+dur(pSec)+(pSets>1?(pPause>0?', avec '+dur(pPause)+' de pause entre chaque':', sans pause'):'')+'. Je lance, le chrono enchaîne tout seul.</p>'+
    frames("planche","")+
    '<div class="btns"><button class="tbtn" id="plankGo">▶ Lancer les '+pSets+' planches</button></div>'+
    '<div class="timer" id="timerPlank"><div class="lbl"></div><div class="big"></div><div class="nx"></div><button class="stop">■ Arrêter</button></div>'+
    chips("plank",pSets,"Planche")+'</div>';

  html+='<div class="step"><h2>3 · Jumping jacks : '+jSets+' × '+jReps+'</h2>'+
    '<p class="what">'+jSets+' série'+(jSets>1?'s':'')+' de '+jReps+' jumping jacks'+(jSets>1&&jPause>0?', avec '+dur(jPause)+' de pause entre chaque. Quand je coche une série, la pause se lance toute seule.':'.')+'</p>'+
    frames("jumping","")+
    '<div class="timer" id="timerJJ"><div class="lbl"></div><div class="big"></div><div class="nx"></div><button class="stop">■ Arrêter</button></div>'+
    chips("jj",jSets,"Série")+'</div>';

  document.getElementById("steps").innerHTML=html;

  // ---- Cases à cocher ----
  function refresh(){
    var left=0, i;
    for(i=0;i<ids.length;i++){ if(!get(ids[i])) left++; }
    var btn=document.getElementById("finish");
    btn.className=left===0?"ready":"";
    document.getElementById("left").textContent=left===0?"Bravo, tout est coché !":"Il reste "+left+" case"+(left>1?"s":"")+" à cocher.";
  }
  function setChip(id,on){
    set(id,on);
    var el=document.querySelector('.chip2[data-id="'+id+'"]');
    if(el) el.className="chip2"+(on?" on":"");
    refresh();
  }

  // ---- Chronomètre : enchaîne une liste d'étapes (temps, puis pause, puis temps...) ----
  var tick=null, audio=null, running=null;   // running : la boîte du chrono en cours
  function beep(){
    try{
      var AC=window.AudioContext||window.webkitAudioContext; if(!AC) return;
      if(!audio) audio=new AC();
      var o=audio.createOscillator(), g=audio.createGain();
      o.connect(g); g.connect(audio.destination); o.frequency.value=880; g.gain.value=0.2;
      o.start(0); o.stop(audio.currentTime+0.4);
    }catch(e){}
    try{ if(navigator.vibrate) navigator.vibrate(300); }catch(e2){}
  }
  function stopTimer(){
    if(tick){ clearInterval(tick); tick=null; }
    running=null;
    var all=document.querySelectorAll(".timer"), i;
    for(i=0;i<all.length;i++) all[i].className="timer";
  }
  function runList(box,list){
    stopTimer();
    try{ var AC=window.AudioContext||window.webkitAudioContext; if(AC && !audio) audio=new AC(); }catch(e){}
    var idx=0, big=box.querySelector(".big"), lbl=box.querySelector(".lbl"), nx=box.querySelector(".nx"), okb=box.querySelector(".okb");
    box.querySelector(".stop").onclick=stopTimer;
    running=box;
    function begin(){
      if(okb){ okb.style.display="none"; okb.onclick=null; }
      big.className="big";
      if(idx>=list.length){ box.className="timer show end"; lbl.textContent="Terminé !"; big.textContent="✓"; nx.textContent=""; tick=null; running=null; return; }
      var it=list[idx], left=it.sec;
      box.className="timer show"+(it.kind==="pause"?" resting":"");
      lbl.textContent=it.label; big.textContent=left;
      nx.textContent=(idx+1<list.length)?"Ensuite : "+list[idx+1].label:"";
      if(it.manual && okb){   // exercice en répétitions : l'enfant dit quand il a fini (la page ne se recharge pas pendant ce temps)
        big.className="big txt"; big.textContent=it.big||"";
        okb.style.display="inline-block";
        tick=setInterval(function(){}, 60000);
        okb.onclick=function(){
          okb.onclick=null; clearInterval(tick); tick=null; beep();
          if(it.onEnd) it.onEnd();
          idx++; begin();
        };
        return;
      }
      tick=setInterval(function(){
        left--; big.textContent=left;
        if(left<=0){
          clearInterval(tick); tick=null; beep();
          if(it.onEnd) it.onEnd();
          idx++; begin();
        }
      },1000);
    }
    begin();
  }

  var chipEls=document.querySelectorAll(".chip2");
  for(var ci=0;ci<chipEls.length;ci++){
    chipEls[ci].onclick=function(){
      var id=this.getAttribute("data-id"), on=!get(id);
      setChip(id,on);
      // jumping jacks : la pause se lance toute seule après une série cochée (sauf la dernière), sauf si un autre chrono tourne
      // (le circuit, les planches : il ne doit pas s'arrêter)
      var m=/^jj(\d+)$/.exec(id), jjBox=document.getElementById("timerJJ");
      if(on && m && parseInt(m[1],10)<jSets && jPause>0 && (!tick || running===jjBox)){
        runList(jjBox,[{label:"Pause avant la série "+(parseInt(m[1],10)+1),sec:jPause,kind:"pause"}]);
      }
    };
  }
  var circuitGo=document.getElementById("circuitGo");
  if(circuitGo) circuitGo.onclick=function(){
    var list=[{label:"Prépare-toi",sec:3,kind:"pause"}], r, i, p, sec, last, it;
    function mark(n){ return function(){ setChip("round"+n,true); }; }
    for(r=1;r<=rounds;r++){
      for(i=0;i<EXO_ORDER.length;i++){
        p=EXO_ORDER[i]; sec=exoSec(p[1]); last=(i===EXO_ORDER.length-1);
        it=sec?{label:"Tour "+r+" / "+rounds+" · "+p[0], sec:sec}:{label:"Tour "+r+" / "+rounds+" · "+p[0]+" : "+fois(reps), manual:true, big:fois(reps)};
        if(last) it.onEnd=mark(r);
        list.push(it);
        if(!last && exPause>0) list.push({label:"Pause "+dur(exPause), sec:exPause, kind:"pause"});
      }
      if(r<rounds && roundPause>0) list.push({label:"Pause avant le tour "+(r+1), sec:roundPause, kind:"pause"});
    }
    runList(document.getElementById("timerCircuit"),list);
  };
  document.getElementById("plankGo").onclick=function(){
    var list=[{label:"Prépare-toi",sec:3,kind:"pause"}], i;
    function mk(n){ return function(){ setChip("plank"+n,true); }; }
    for(i=1;i<=pSets;i++){
      list.push({label:"Planche "+i+" / "+pSets,sec:pSec,onEnd:mk(i)});
      if(i<pSets && pPause>0) list.push({label:"Pause "+dur(pPause),sec:pPause,kind:"pause"});
    }
    runList(document.getElementById("timerPlank"),list);
  };

  // ---- Terminé : coche le circuit de sport du jour et retourne à la liste ----
  // (marqué par le moteur, chores-core.js : pas une autre tâche avec un lien que les parents auraient mise au moment Sport)
  document.getElementById("finish").onclick=function(){
    var left=0, i;
    for(i=0;i<ids.length;i++){ if(!get(ids[i])) left++; }
    if(left>0) return;
    var tomorrow=C.addDays(today,1), tasks=C.buildTasks(cfg,today,tomorrow);
    tasks.forEach(function(t){ if(t.circuit) C.setDone(kid,t,today,true); });
    location.href=back;
  };
  refresh();
})();
