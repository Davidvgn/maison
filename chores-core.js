/* ================================================================
   Cœur commun (pages enfant + tablette) : calendrier, liste des
   tâches du jour, mémorisation des coches (Firebase via sync.js si
   l'appareil est connecté, sinon sur l'appareil).
   Écrit en JavaScript ancien (ES5) pour tourner sur un vieil iPad
   (pas de fetch, padStart, URLSearchParams, AbortController...).
   ================================================================ */
(function(){
  "use strict";

  var VERSION = "v2";   // v2 : identifiants de tâche stables (ne dépendent plus de la position)
  var DAY_NAMES = ["dimanche","lundi","mardi","mercredi","jeudi","vendredi","samedi"];
  var MONTHS = ["janvier","février","mars","avril","mai","juin","juillet","août","septembre","octobre","novembre","décembre"];

  // ---- Règles de la maison (communes à tous) ----
  var RULES = [
    {b:"📵", t:"À 19 h, plus d'écran.", hard:true},
    {b:"🛏️", t:"Au lit à 20h30 (lecture 30 min). À 21h, lumière éteinte — même si on a pris du retard.", hard:true},
    {b:"🚰", t:"Je vérifie si le lave-vaisselle est sale avant de mettre quelque chose dans l'évier."},
    {b:"🍽️", t:"Je nettoie bien la table quand j'ai fini de manger."},
    {b:"🧺", t:"Je mets mes affaires sales dans la panière à linge sale."},
    {b:"👟", t:"Quand je rentre, je range mes chaussures dans le meuble à chaussures."}
  ];

  // gate = les tâches du bloc doivent être faites avant d'avoir droit aux écrans
  // (sauf « Avant 19 h » le mercredi et le week-end, jours de repos : voir buildTasks)
  var BLOCKS = [
    // État de la maison (lave-vaisselle, sèche-linge, étendage) : voir house.js ; n'apparaît que s'il y a quelque chose à faire
    {key:"maison",    emoji:"🏡", title:"Pour la maison", sub:"",                     gate:false},
    // Tâches ponctuelles données par les parents pour ce jour (voir extraTasks) ; chacune dit si elle bloque l'écran
    {key:"ponctuel",  emoji:"⭐", title:"En plus aujourd'hui", sub:"de la part des parents", gate:true},
    {key:"matin",    emoji:"☀️", title:"Le matin",       sub:"",                     gate:true},
    {key:"rentrant", emoji:"🏠", title:"En rentrant",    sub:"après l'école",        gate:true},
    {key:"apprendre",emoji:"📖", title:"Apprendre et lire", sub:"",                     gate:true},
    {key:"menage",   emoji:"🧹", title:"Ménage chambre", sub:"",                     gate:true},
    {key:"sport",    emoji:"💪", title:"Sport",          sub:"",                     gate:true},
    {key:"avant19",  emoji:"🚿", title:"Avant 19 h",     sub:"entre 18 h et 19 h", gate:true},
    {key:"soir",     emoji:"🌙", title:"Le soir",        sub:"",                     gate:false}
  ];
  function blockInfo(key){ for(var i=0;i<BLOCKS.length;i++){ if(BLOCKS[i].key===key) return BLOCKS[i]; } return null; }

  // ---- Vacances zone A (Grenoble) : repli si l'open data est injoignable ----
  var VAC_FALLBACK = [
    ["2025-10-18","2025-11-02"],["2025-12-20","2026-01-04"],["2026-02-07","2026-02-22"],
    ["2026-04-04","2026-04-19"],["2026-07-04","2026-08-31"],["2026-10-17","2026-11-01"],
    ["2026-12-19","2027-01-03"],["2027-02-13","2027-02-28"],["2027-04-10","2027-04-25"],
    ["2027-07-03","2027-08-31"]
  ];
  var VAC = VAC_FALLBACK.slice();

  function pad2(n){ return (n<10?"0":"")+n; }
  function ymd(d){ return d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-"+pad2(d.getDate()); }
  function addDays(d,n){ var x=new Date(d.getTime()); x.setDate(x.getDate()+n); return x; }
  function dateKey(d){ return d.getFullYear()+"-"+(d.getMonth()+1)+"-"+d.getDate(); }

  function vacName(d){
    var m=d.getMonth();
    if(m===6||m===7) return "Vacances d'été";
    if(m===9||m===10) return "Vacances de la Toussaint";
    if(m===11||m===0) return "Vacances de Noël";
    if(m===1||m===2) return "Vacances d'hiver";
    if(m===3) return "Vacances de printemps";
    return "Vacances";
  }

  // ---- Fériés français (calculés, toutes années) ----
  function easterSunday(Y){
    var a=Y%19,b=Math.floor(Y/100),c=Y%100,d=Math.floor(b/4),e=b%4,
        f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,
        i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),
        month=Math.floor((h+l-7*m+114)/31),day=((h+l-7*m+114)%31)+1;
    return new Date(Y,month-1,day);
  }
  function holidayName(d){
    var Y=d.getFullYear(), key=pad2(d.getMonth()+1)+"-"+pad2(d.getDate());
    var FIXED={"01-01":"Jour de l'An","05-01":"Fête du Travail","05-08":"Victoire 1945",
      "07-14":"Fête nationale","08-15":"Assomption","11-01":"Toussaint","11-11":"Armistice","12-25":"Noël"};
    if(FIXED[key]) return FIXED[key];
    var e=easterSunday(Y), s=ymd(d);
    if(s===ymd(addDays(e,1))) return "Lundi de Pâques";
    if(s===ymd(addDays(e,39))) return "Ascension";
    if(s===ymd(addDays(e,50))) return "Lundi de Pentecôte";
    return null;
  }
  function inVacances(d){
    var s=ymd(d);
    for(var i=0;i<VAC.length;i++){ if(s>=VAC[i][0] && s<=VAC[i][1]) return true; }
    return false;
  }

  function dayState(d, cfg){
    var weekdays=(cfg&&cfg.schoolWeekdays)||[1,2,4,5];
    if(inVacances(d)) return {key:"vac", val:"Vacances 🏖️", school:false};
    var hn=holidayName(d);
    if(hn) return {key:"ferie", val:"Férié 🎉", school:false, name:hn};
    var dow=d.getDay();
    if(weekdays.indexOf(dow)!==-1) return {key:"school", val:"École ✏️", school:true};
    if(dow===0||dow===6) return {key:"weekend", val:"Week-end 🏠", school:false};
    return {key:"off", val:"Pas d'école 🏠", school:false};
  }

  // ---- Date « maintenant » (?date=2026-10-07&time=17:30 pour tester) ----
  function qs(name){
    var m=new RegExp("[?&]"+name+"=([^&]*)").exec(location.search);
    return m?decodeURIComponent(m[1]):null;
  }
  function now(){
    var ds=qs("date");
    if(ds){
      var p=ds.split("-");
      if(p.length===3){
        var h=8, mi=0, tm=qs("time");
        if(tm){ var q=tm.split(":"); h=parseInt(q[0],10)||0; mi=parseInt(q[1],10)||0; }
        var d=new Date(+p[0], +p[1]-1, +p[2], h, mi, 0);
        if(!isNaN(d.getTime())) return d;
      }
    }
    return new Date();
  }
  function isoWeekKey(d){
    var t=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));
    var day=t.getUTCDay()||7; t.setUTCDate(t.getUTCDate()+4-day);
    var ys=new Date(Date.UTC(t.getUTCFullYear(),0,1));
    var w=Math.ceil((((t-ys)/86400000)+1)/7);
    return t.getUTCFullYear()+"-W"+w;
  }

  // Jours de repos (mercredi, samedi, dimanche) : « Avant 19 h » ne conditionne pas les écrans
  function isRestDay(d){ var w=d.getDay(); return w===3||w===0||w===6; }

  // Texte sans balises : les libellés donnés par les parents sont affichés tels quels dans les pages
  function esc(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }

  // ---- Réglages des parents (page reglages.html, rangés dans la base sous /config) ----
  // /config/<enfant>/sport   = JSON {rounds, reps, plankSets, plankSec, plankPause, jjSets, jjReps, jjPause, exPause, roundPause,
  //                            t:{abdos, biceps, squats, epaules} (temps de chaque exercice du circuit, en secondes ; 0 = en répétitions),
  //                            w:{…} (matériel), n:{…} (remarques), days:[3,0] (jours où le sport est obligatoire)}
  // /config/<enfant>/taches  = JSON [{k, b, e, l, n, d, s, v, we, o, c, f, r}] : SES tâches à lui, et les tâches communes modifiées
  //                            pour lui. Remplacent morningExtra, afterSchoolExtra, sportExtra et eveningExtra de children.js.
  //                            k = clé de la coche (ne change pas si le libellé change), b = bloc, e = emoji, l = libellé, n = précision,
  //                            d = jours (0 = dimanche ; absent = tous les jours), s = jours d'école seulement, v = veille d'un jour
  //                            d'école seulement, we = 1 fois le week-end, o = facultative, c = premier jour (AAAA-MM-JJ),
  //                            f = dernier jour (tâche retirée : elle compte encore dans le bilan des jours d'avant),
  //                            r = repère de la tâche commune qu'elle remplace pour cet enfant (CATALOG) : même clé k, donc mêmes coches.
  //                            Plusieurs entrées pour un même r (retirée puis remise, changée de moment de la journée) : leurs dates
  //                            ne se chevauchent pas, chacune compte pour ses jours ; dès qu'il en a une, la tâche de départ ne revient plus.
  //                            « En rentrant » (b = rentrant) : jours d'école seulement, pour toute tâche.
  // /config/<enfant>/cachees = JSON ["matin_Fairemonlit", …] : tâches communes masquées pour cet enfant (page d'avant le 29/11 ;
  //                            toujours lu, plus écrit : une entrée r redonne la tâche à l'enfant)
  // /config/ecran/<AAAAMMJJ><enfant> = "motif" : journée sans écran décidée par les parents
  // Sans réglage enregistré (ou appareil pas connecté), CATALOG et children.js font foi.
  var SPORT_NUM = {rounds:[1,20], reps:[1,50], plankSets:[1,10], plankSec:[3,600], plankPause:[0,300], jjSets:[1,10], jjReps:[1,100], jjPause:[0,600],
                   exPause:[0,120], roundPause:[0,600]};
  var SPORT_DEF = {exPause:10, roundPause:30};   // pauses du circuit au chrono (pas dans children.js)
  var EXO_SEC = [0,600];                          // temps d'un exercice du circuit (0 = en répétitions)
  var EXOS = ["abdos","biceps","squats","epaules"];
  var EXO_LABELS = {abdos:"abdos", biceps:"biceps", squats:"squats", epaules:"épaules"};
  var OWN_BLOCKS = ["matin","rentrant","apprendre","menage","sport","avant19","soir"];
  var NO_BAN = "Décision des parents";
  var parsedConf = {};
  function parseConf(s){
    if(typeof s!=="string" || !s) return null;
    if(parsedConf.hasOwnProperty(s)) return parsedConf[s];
    var v=null; try{ v=JSON.parse(s); }catch(e){}
    parsedConf[s]=v;
    return v;
  }
  function confGroup(name){ return (window.Sync && window.Sync.enabled) ? window.Sync.getGroup("config", name) : {}; }
  function intIn(v, r){ var n=parseInt(v,10); return (isNaN(n) || n<r[0] || n>r[1]) ? null : n; }
  function dayList(v){
    if(!(v instanceof Array)) return null;
    var out=[], i, n;
    for(i=0;i<v.length;i++){ n=parseInt(v[i],10); if(n>=0 && n<=6 && out.indexOf(n)===-1) out.push(n); }
    return out;
  }
  function confText(v, max){ return typeof v==="string" ? v.replace(/[<>|\r\n\t]+/g," ").replace(/^\s+|\s+$/g,"").slice(0,max) : ""; }
  function isDay(v){ return typeof v==="string" && /^\d\d\d\d-\d\d-\d\d$/.test(v); }
  // Clé de coche d'une tâche : le libellé sans accents ni signes (la même que les tâches de children.js depuis toujours)
  function taskKey(label){ return String(label).replace(/[^a-zA-Z0-9]/g,"").slice(0,40); }
  // Durée lisible : 45 s · 1 min · 1 min 15 s
  function dur(sec){
    if(sec<60) return sec+" s";
    var m=Math.floor(sec/60), s=sec%60;
    return m+" min"+(s?" "+s+" s":"");
  }
  // Le circuit en une ligne (tâche du jour, aperçu des réglages) ; sans exercice au temps, le texte d'avant
  function sportText(sp){
    sp=sp||{};
    var t=sp.t||{}, timed=EXOS.filter(function(x){ return t[x]>0; }), circ, n=sp.rounds||5, tours=n+" tour"+(n>1?"s":"");
    if(!timed.length) circ=tours+" × "+(sp.reps||10)+" de chaque exercice";
    else circ=tours+" ("+EXOS.map(function(x){ return EXO_LABELS[x]+" "+(t[x]>0?dur(t[x]):(sp.reps||10)+" fois"); }).join(", ")+")";
    return circ+" · planche "+(sp.plankSets||3)+" × "+(sp.plankSec||45)+" s · "+(sp.jjSets||3)+" × "+(sp.jjReps||10)+" jumping jacks";
  }

  // ---- Les tâches communes aux trois (CATALOG), dans l'ordre de la journée ----
  // r = repère fixe : il ne change JAMAIS, même si le libellé change ici (les tâches communes modifiées par les parents le visent).
  // b = bloc ; e, l, n = emoji, libellé, précision ; d (jours, ou fonction de l'enfant), s, v, we, o : comme les tâches à lui.
  // kid(cfg) = l'enfant a cette tâche au départ ; lab(cfg) / note(cfg) = libellé / précision propres à l'enfant ;
  // href(cfg), ll = lien vers une page (chrono, guide) ; special = circuit de sport ou lave-vaisselle (règles à part).
  // {own:"bloc"} = place de SES tâches à lui dans ce bloc (« En rentrant » : jours d'école seulement, comme toujours).
  // L'identifiant d'une coche reste bloc + libellé de départ (taskKey) : il ne dépend pas de ce catalogue.
  var WEEKEND=[6,0], WEEKDAYS=[1,2,3,4,5];
  var POEM="Poésie : je relis ce que je sais + j'apprends au moins 2 lignes de plus";
  function guide(g){ return function(c){ return "guide.html?g="+g+"&kid="+c.key; }; }
  var CATALOG=[
    {r:"matin_teindremaveilleuse", b:"matin", e:"💡", l:"Éteindre ma veilleuse", kid:function(c){ return c.veilleuse!==false; }},
    {r:"matin_Allerauxtoilettes", b:"matin", e:"🚻", l:"Aller aux toilettes"},
    {r:"matin_Fairemonlit", b:"matin", e:"🛏️", l:"Faire mon lit"},
    {own:"matin"},
    {r:"matin_Fairematoilette", b:"matin", e:"🧼", l:"Faire ma toilette", note:function(c){ return c.toiletteNote || "Me laver les mains et le visage + mettre du déo"; }},
    {r:"matin_Mhabiller", b:"matin", e:"👕", l:"M'habiller"},
    {r:"matin_Prparermonpetitdj", b:"matin", e:"🥣", l:"Préparer mon petit-déj"},
    {r:"matin_Mangermonpetitdj", b:"matin", e:"🍞", l:"Manger mon petit-déj"},
    {r:"matin_Dbarrassermonpetitdj", b:"matin", e:"🍽️", l:"Débarrasser mon petit-déj"},
    {r:"matin_Nettoyermaplacetable", b:"matin", e:"🧽", l:"Nettoyer ma place à table"},
    {r:"matin_Mebrosserlesdents", b:"matin", e:"🪥", l:"Me brosser les dents", n:"3 minutes, avec le chrono", href:guide("dents_matin"), ll:"▶ Lancer le chrono 3 min"},
    {r:"matin_Mecoiffer", b:"matin", e:"💇", l:"Me coiffer"},
    {r:"matin_Prendremonsacdcole", b:"matin", e:"🎒", l:"Prendre mon sac d'école", s:1},
    {r:"rentrant_Fairemesdevoirs", b:"rentrant", e:"📚", l:"Faire mes devoirs", s:1},
    {own:"rentrant"},
    // le week-end, révisions + dictée avec Papa ; en semaine, la poésie (Liam et Nina)
    {r:"apprendre_Rvisermesleons", b:"apprendre", e:"📖", d:WEEKEND,
     lab:function(c){ return c.poetry?"Réviser mes leçons et/ou ma poésie":"Réviser mes leçons"; }, note:function(c){ return c.poetry?POEM:""; }},
    {r:"apprendre_FairemadicteavecPapa", b:"apprendre", e:"✍️", l:"Faire ma dictée avec Papa", d:WEEKEND},
    {r:"apprendre_Rvisermaposieousilnyenapasunedemesleons", b:"apprendre", e:"📖", l:"Réviser ma poésie (ou, s'il n'y en a pas, une de mes leçons)", n:POEM, d:WEEKDAYS,
     kid:function(c){ return !!c.poetry; }},
    {r:"apprendre_Lireaumoinsunepagedemonlivre", b:"apprendre", e:"📚", l:"Lire au moins une page de mon livre"},
    {own:"apprendre"},
    // ménage de la chambre : le mercredi, et 1 fois le week-end (même coche que le mercredi pour les trois premières)
    {r:"menage_Passerlaspirateurdansmachambre", b:"menage", e:"🧹", l:"Passer l'aspirateur dans ma chambre", d:[3]},
    {r:"menage_Fairelapoussire", b:"menage", e:"🌬️", l:"Faire la poussière", d:[3]},
    {r:"menage_Passerlalingette", b:"menage", e:"🧽", l:"Passer la lingette", d:[3]},
    {r:"menage_Passerlaspirateurdansmachambre_we", b:"menage", e:"🧹", l:"Passer l'aspirateur dans ma chambre", n:"1 fois ce week-end (samedi ou dimanche)", we:1},
    {r:"menage_Fairelapoussire_we", b:"menage", e:"🌬️", l:"Faire la poussière", n:"1 fois ce week-end", we:1},
    {r:"menage_Passerlalingette_we", b:"menage", e:"🧽", l:"Passer la lingette", n:"1 fois ce week-end", we:1},
    {r:"menage_Viderlacorbeilledemachambre", b:"menage", e:"🗑️", l:"Vider la corbeille de ma chambre", n:"1 fois ce week-end", we:1},
    {r:"menage_Nettoyermafentrelintrieurseulement", b:"menage", e:"🪟", l:"Nettoyer ma fenêtre (à l'intérieur seulement)", n:"1 fois ce week-end · jamais l'extérieur", we:1,
     href:guide("fenetre"), ll:"▶ Voir comment faire"},
    {r:"menage_Nettoyerlemiroirdemachambre", b:"menage", e:"🪞", l:"Nettoyer le miroir de ma chambre", n:"1 fois ce week-end", we:1},
    {r:"menage_retour_manager", b:"menage", e:"💬", we:1, kid:function(c){ return !!c.managedBy; },
     lab:function(c){ return "Écouter le retour de "+(c.managedBy||{}).name+" sur ma fenêtre"; }, n:"Il est mon manager : je corrige ce qu'il me montre"},
    {r:"menage_verif_manager", b:"menage", e:"🧑‍🏫", we:1, kid:function(c){ return !!c.manages; },
     lab:function(c){ return "Vérifier la fenêtre de "+(c.manages||{}).name+" (je suis son manager)"; },
     note:function(c){ return "Après que "+(c.manages||{}).name+" a fini : je contrôle, puis je lui fais mon retour"; },
     href:function(c){ return c.manages?"guide.html?g=verif&kid="+c.key+"&of="+c.manages.key:null; }, ll:"▶ Voir quoi vérifier"},
    {own:"menage"},
    {r:"sport_Moncircuitsportdujour", b:"sport", e:"🏋️", l:"Mon circuit sport du jour", special:"sport",
     href:function(c){ return "sport.html?kid="+c.key; }, ll:"▶ Voir les exercices"},
    {r:"sport_Bougerdehorsenplus", b:"sport", e:"🏃", l:"Bouger dehors en plus", n:"Bouger pour de vrai (vélo, foot, balade active...) · si j'en ai envie", d:WEEKEND, o:1},
    {own:"sport"},
    {r:"avant19_Choisirlordredepassageladouche", b:"avant19", e:"📋", l:"Choisir l'ordre de passage à la douche", n:"Je décide qui passe en premier, en deuxième et en troisième",
     kid:function(c){ return !!c.showerLead; }},
    {r:"avant19_Prendremadouche", b:"avant19", e:"🚿", l:"Prendre ma douche", n:"Avant 19 h · quand j'ai fini, je préviens le suivant"},
    {r:"avant19_Vrifierquetoutlemondesuitlepassage", b:"avant19", e:"👀", l:"Vérifier que tout le monde suit le passage", n:"Chacun prévient le suivant, personne ne traîne : tout fini avant 19 h",
     kid:function(c){ return !!c.showerLead; }},
    {r:"avant19_Melaverlescheveux", b:"avant19", e:"🧴", l:"Me laver les cheveux", d:function(c){ return c.hairDays||[3,0]; }},
    {r:"avant19_Memettreenpyjama", b:"avant19", e:"🛌", l:"Me mettre en pyjama",
     note:function(c){ return c.keepClothes?"T-shirt, sous-vêtements et chaussettes dans le linge sale. Je GARDE mon pull et mon pantalon pour demain.":"Mes vêtements du jour dans le linge sale"; }},
    {r:"avant19_Prparermesvtementspourdemain", b:"avant19", e:"👚", l:"Préparer mes vêtements pour demain",
     note:function(c){ return c.keepClothes?"Pull et pantalon d'aujourd'hui + t-shirt, sous-vêtements et chaussettes propres":""; }},
    // Tant que l'état de la maison n'est pas branché, la tâche habituelle reste ; ensuite c'est le bouton « Lancé » des parents qui la déclenche.
    // Elle est toujours comptée dans la numérotation des identifiants, puis retirée : les identifiants des autres tâches
    // ne dépendent pas de la maison branchée ou non (le bilan, qui ne la branche pas, retrouve les mêmes). Jamais modifiable.
    {r:"avant19_Viderlelavevaisselle", b:"avant19", e:"🍽️", l:"Vider le lave-vaisselle", n:"D'abord je vérifie qu'il est propre. Si je ne sais pas, j'envoie un SMS pour demander si je dois le faire.",
     special:"fallback"},
    {r:"avant19_Jevrifiequemeschaussuressontbienrangesda", b:"avant19", e:"👟", l:"Je vérifie que mes chaussures sont bien rangées dans le meuble à chaussures"},
    {own:"avant19"},
    // LE SOIR — cuisine/tâches d'abord (ses tâches à lui), puis coucher
    {own:"soir"},
    {r:"soir_Rangermachambre", b:"soir", e:"✨", l:"Ranger ma chambre"},
    {r:"soir_Mebrosserlesdentsengrand", b:"soir", e:"⏱️", l:"Me brosser les dents en grand", n:"3 min à la main + 2 min à la brosse électrique", href:guide("dents_soir"), ll:"▶ Lancer le chrono 3 + 2 min"},
    {r:"soir_Fairemonbaindebouche", b:"soir", e:"🫧", l:"Faire mon bain de bouche", n:"Après le brossage"},
    {r:"soir_Branchermontlphoneencharge", b:"soir", e:"📱", l:"Brancher mon téléphone en charge"},
    {r:"soir_Branchermonordimasourisetmesconsolesench", b:"soir", e:"🔌", l:"Brancher mon ordi, ma souris et mes consoles en charge"},
    {r:"soir_Mettremonrveil6h45auplustard", b:"soir", e:"⏰", l:"Mettre mon réveil à 6h45 (au plus tard)", v:1},   // veille d'école seulement
    {r:"soir_Prparermonsacpourdemain", b:"soir", e:"🎒", l:"Préparer mon sac pour demain", v:1},
    {r:"soir_Allerauxtoilettesavantdemecoucher", b:"soir", e:"🚻", l:"Aller aux toilettes avant de me coucher"}
  ];
  var CAT_BY_R={}, CAT_POS={}, OWN_POS={};
  CATALOG.forEach(function(item, i){ if(item.own) OWN_POS[item.own]=i; else { CAT_BY_R[item.r]=item; CAT_POS[item.r]=i; } });
  function hasKey(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }
  // La tâche commune de ce repère (null : pas dans le catalogue)
  function catItem(r){ return (r && hasKey(CAT_BY_R, r)) ? CAT_BY_R[r] : null; }

  // La tâche commune telle qu'au départ pour cet enfant, au format des réglages (null : il ne l'a pas au départ)
  function catDefault(item, cfg){
    if(!item || item.own || (item.kid && !item.kid(cfg))) return null;
    var l=item.lab?item.lab(cfg):item.l, n=item.note?item.note(cfg):item.n, d=typeof item.d==="function"?item.d(cfg):item.d;
    return {r:item.r, k:taskKey(l), b:item.b, e:item.e, l:l, n:n||"", d:d?d.slice():null, s:!!item.s, v:!!item.v, we:!!item.we, o:!!item.o, c:"", f:""};
  }

  // Les tâches propres à l'enfant écrites dans children.js, au format des réglages
  function defaultOwn(cfg){
    var out=[];
    [["morningExtra","matin"],["afterSchoolExtra","rentrant"],["sportExtra","sport"],["eveningExtra","soir"]].forEach(function(p){
      (cfg[p[0]]||[]).forEach(function(x){
        out.push({k:taskKey(x.label), b:p[1], e:x.emoji||"", l:x.label, n:x.note||"", d:x.days?x.days.slice():null,
                  s:!!x.schoolOnly, v:false, we:!!(x.weekendOnly || x.scope==="weekend"), o:!!x.optional, c:"", f:""});
      });
    });
    return out;
  }
  function cleanOwn(list){
    var out=[];
    list.forEach(function(x){
      if(!x || typeof x!=="object") return;
      var l=confText(x.l,80);
      if(!l) return;
      var o={k:/^[A-Za-z0-9]{1,40}$/.test(x.k||"")?x.k:taskKey(l), b:OWN_BLOCKS.indexOf(x.b)!==-1?x.b:"soir",
             e:confText(x.e,8), l:l, n:confText(x.n,120), d:dayList(x.d), s:!!x.s, v:!!x.v, we:!!x.we, o:!!x.o,
             c:isDay(x.c)?x.c:"", f:isDay(x.f)?x.f:""};
      if(typeof x.r==="string" && /^[A-Za-z0-9_]{1,60}$/.test(x.r)) o.r=x.r;
      out.push(o);
    });
    return out;
  }
  // Réglages effectifs d'un enfant : children.js, puis par-dessus ce que les parents ont réglé dans la base
  function kidCfg(cfg){
    if(!cfg || !cfg.key || cfg.merged) return cfg;
    var g=confGroup(cfg.key), sp=parseConf(g.sport), own=parseConf(g.taches), hid=parseConf(g.cachees);
    var out={}, k, s={}, w={}, n={}, tt={}, base=cfg.sport||{}, bw=cfg.sportWeights||{}, bn=cfg.sportNotes||{}, days=[3,0], v, dd;
    for(k in cfg){ if(cfg.hasOwnProperty(k)) out[k]=cfg[k]; }
    for(k in base){ if(base.hasOwnProperty(k) && k!=="t") s[k]=base[k]; }
    for(k in SPORT_DEF){ if(SPORT_DEF.hasOwnProperty(k) && typeof s[k]!=="number") s[k]=SPORT_DEF[k]; }
    EXOS.forEach(function(x){ w[x]=bw[x]||""; n[x]=bn[x]||""; tt[x]=(base.t && intIn(base.t[x],EXO_SEC)) || 0; });
    if(sp && typeof sp==="object"){
      for(k in SPORT_NUM){ if(SPORT_NUM.hasOwnProperty(k) && sp.hasOwnProperty(k)){ v=intIn(sp[k],SPORT_NUM[k]); if(v!==null) s[k]=v; } }
      if(sp.t && typeof sp.t==="object") EXOS.forEach(function(x){ if(sp.t.hasOwnProperty(x)){ var tv=intIn(sp.t[x],EXO_SEC); if(tv!==null) tt[x]=tv; } });
      if(sp.w && typeof sp.w==="object") EXOS.forEach(function(x){ if(typeof sp.w[x]==="string") w[x]=confText(sp.w[x],40); });
      if(sp.n && typeof sp.n==="object") EXOS.forEach(function(x){ if(typeof sp.n[x]==="string") n[x]=confText(sp.n[x],120); });
      dd=dayList(sp.days); if(dd) days=dd;
    }
    s.t=tt;
    out.sport=s; out.sportWeights=w; out.sportNotes=n; out.sportDays=days;
    out.ownFromConf=(own instanceof Array);
    out.own=out.ownFromConf?cleanOwn(own):defaultOwn(cfg);
    out.hidden=(hid instanceof Array)?hid.filter(function(x){ return typeof x==="string"; }):[];
    out.merged=true;
    return out;
  }
  // Empreinte des réglages (pour redessiner une page quand les parents en changent un)
  function confSig(){
    var out=[], kids=["jeremy","liam","nina"], i, g, ban=confGroup("ecran"), k, keys=[];
    for(i=0;i<kids.length;i++){ g=confGroup(kids[i]); out.push((g.sport||"")+"#"+(g.taches||"")+"#"+(g.cachees||"")); }
    for(k in ban){ if(ban.hasOwnProperty(k)) keys.push(k+"="+ban[k]); }
    keys.sort();
    return out.join("|")+"|"+keys.join(";");
  }
  // Journée sans écran décidée par les parents : le motif (texte, éventuellement vide), ou null
  function banKey(d, kid){ return ymd(d).replace(/-/g,"")+kid; }
  function screenBan(kid, d){
    var g=confGroup("ecran"), k=banKey(d,kid);
    if(!g.hasOwnProperty(k)) return null;
    var m=String(g[k]||"");
    return m===NO_BAN ? "" : m;
  }

  // ---- Construction des tâches du jour ----
  // Une tâche réglée par les parents tombe-t-elle ce jour-là ? (ses jours, l'école, ses dates de début et de fin)
  function entryOn(x, dow, td, school, schoolT, isWeekend){
    if(x.c && td<x.c) return false;      // ajoutée après ce jour-là (bilan d'une semaine passée)
    if(x.f && td>x.f) return false;      // retirée avant ce jour-là : elle compte encore pour les jours d'avant
    if(x.b==="rentrant" && !school) return false;   // « En rentrant » : jours d'école seulement (tâche commune modifiée comprise)
    if(x.d && x.d.indexOf(dow)===-1) return false;
    if(x.s && !school) return false;
    if(x.v && !schoolT) return false;    // veille d'un jour d'école
    if(x.we && !isWeekend) return false; // « 1 fois le week-end » = samedi OU dimanche
    return true;
  }
  // Tâches communes modifiées pour cet enfant : repère -> ses entrées, dans l'ordre de sa liste (plusieurs si elle a été
  // retirée puis remise, ou changée de moment de la journée : chacune compte pour ses dates)
  function overrides(own){
    var o={};
    own.forEach(function(x){ if(catItem(x.r)){ if(!hasKey(o, x.r)) o[x.r]=[]; o[x.r].push(x); } });
    return o;
  }
  // L'entrée qui représente une tâche commune dans les réglages : celle en cours (pas finie avant le jour td ;
  // s'il y en a plusieurs, celle qui commence le plus tard), sinon la dernière finie
  function pickEntry(list, td){
    var best=null, i, x;
    for(i=0;i<list.length;i++){ x=list[i]; if(!(x.f && x.f<td) && (!best || (x.c||"")>=(best.c||""))) best=x; }
    if(best) return best;
    for(i=0;i<list.length;i++){ x=list[i]; if(!best || x.f>=best.f) best=x; }
    return best;
  }
  // Tâche commune modifiée restée à son moment : elle prend la place de la tâche d'origine (pas celle de ses tâches à lui)
  function atHome(x){ var it=catItem(x.r); return !!(it && it.b===x.b); }

  // opts.noOwn : sans ses tâches à lui ni les tâches communes modifiées ; opts.keepHidden : garde les tâches communes masquées (marquées hidden)
  function buildTasks(cfg, today, tomorrow, opts){
    cfg=kidCfg(cfg);
    opts=opts||{};
    var dow=today.getDay(), td=ymd(today);
    var st=dayState(today,cfg), stm=dayState(tomorrow,cfg);
    var school=st.school, schoolT=stm.school;
    var isWeekend=(dow===0||dow===6);
    var restDay=isRestDay(today);   // jours de repos : « Avant 19 h » ne conditionne pas les écrans
    var own=opts.noOwn?[]:(cfg.own||[]), safe=!!cfg.ownFromConf, ovr=overrides(own);
    // Pour les identifiants : away, tâches qui ne seraient pas là ce jour-là sans le réglage des parents ; near, tâches à lui à leur
    // place seulement par une autre tâche de children.js de même clé (voir ownPlace)
    var t=[], away=[], near=[], defs=null;
    function on(x){ return entryOn(x, dow, td, school, schoolT, isWeekend); }
    // Une tâche à lui est à sa place ce jour-là si une tâche de children.js de même clé, au même moment et de même portée (jour ou
    // « 1 fois le week-end ») y serait ; une tâche créée par les parents (aucune tâche de children.js de cette clé) aussi.
    // 2 : celle de children.js de même rang parmi celles de même clé à ce moment (les deux Febreze de Nina, dans l'ordre de sa liste),
    // 1 : une autre, 0 : pas à sa place
    function ownPlace(x){
      var i, d, n=0, j=-1, any=false, other=false, at=own.indexOf(x);
      if(!defs) defs=defaultOwn(cfg);
      for(i=0;i<at;i++){ if(own[i].b===x.b && own[i].k===x.k && !catItem(own[i].r)) n++; }
      for(i=0;i<defs.length;i++){
        d=defs[i];
        if(d.k!==x.k) continue;
        any=true;
        if(d.b!==x.b) continue;
        j++;
        if(!!d.we===!!x.we && on(d)){ if(j===n) return 2; other=true; }
      }
      return !any ? 2 : (other ? 1 : 0);
    }

    // Tâche réglée par les parents (la sienne, ou une tâche commune modifiée pour lui), à sa place dans le bloc
    function pushConf(x){
      if(!on(x)) return;
      var item=catItem(x.r), href=(item && item.href)?item.href(cfg):null, def, p;
      var task={block:x.b, emoji:safe?esc(x.e||"📌"):(x.e||"📌"), label:safe?esc(x.l):x.l,
                note:x.n?(safe?esc(x.n):x.n):undefined, scope:x.we?"weekend":"daily", optional:!!x.o,
                key:x.k, raw:x.l, own:true};
      if(item){
        task.common=item.r;
        def=catDefault(item, cfg);   // telle qu'au départ : pas pour lui, pas ce jour-là ou pas à ce moment, elle n'est pas à sa place
        if(!(def && def.b===x.b && on(def))) away.push(task);
      } else {
        p=ownPlace(x);
        if(p===0) away.push(task); else if(p===1) near.push(task);
      }
      if(href){ task.href=href; task.linkLabel=item.ll; }
      t.push(task);
    }

    CATALOG.forEach(function(item){
      if(item.own){
        if(item.own==="rentrant" && !school) return;   // « En rentrant » : jours d'école seulement
        own.forEach(function(x){ if(x.b===item.own && !atHome(x)) pushConf(x); });
        return;
      }
      var ovs=hasKey(ovr, item.r)?ovr[item.r]:null, x, task, h;
      if(item.special==="fallback"){   // lave-vaisselle : jamais modifié
        t.push({block:item.b, emoji:item.e, label:item.l, note:item.n, fallback:true});
        return;
      }
      if(item.special==="sport"){      // circuit du jour (ouvre la page d'exercices) : seuls ses enfants se règlent ici, le reste dans le sport
        if(ovs && !ovs.some(on)) return;   // réglé pour cet enfant, et aucune de ses entrées ne couvre ce jour (retiré)
        var sp=cfg.sport||{}, sportMust=(cfg.sportDays||[3,0]).indexOf(dow)!==-1;   // obligatoire : mercredi et dimanche, sauf réglage des parents
        // circuit : la seule tâche que « Terminé » de la page sport coche (pas une autre tâche avec un lien mise au moment Sport)
        task={block:"sport", emoji:item.e, label:item.l, note:sportText(sp)+(sportMust?"":" · si j'en ai envie"),
              optional:!sportMust, href:item.href(cfg), linkLabel:item.ll, circuit:true};
        if(ovs) task.conf=true;        // remis par les parents : plus masqué par la page d'avant
        t.push(task);
        return;
      }
      // modifiée pour lui : ses entrées restées à ce moment, chacune pour ses dates (les autres : avec ses tâches à lui de leur moment)
      if(ovs){ ovs.forEach(function(o){ if(o.b===item.b) pushConf(o); }); return; }
      x=catDefault(item, cfg);
      if(!x || !on(x)) return;
      task={block:item.b, emoji:item.e, label:x.l};
      if(x.n) task.note=x.n;
      if(x.we) task.scope="weekend";
      if(x.o) task.optional=true;
      h=item.href?item.href(cfg):null;
      if(h){ task.href=h; task.linkLabel=item.ll; }
      t.push(task);
    });

    // Identifiant stable : bloc + libellé (le même samedi et dimanche, sur tous les appareils) ;
    // pour ses tâches à lui et les tâches communes modifiées, bloc + clé (la coche ne se perd pas quand les parents renomment la tâche).
    // Deux tâches du même identifiant le même jour (le ménage du mercredi mis aussi le week-end, avec celui du week-end : même clé ;
    // de même les deux Febreze de Nina) : il reste à la première qui est à sa place ce jour-là (pas à une tâche que le réglage des
    // parents y amène : voir away ; une tâche à lui à sa place par sa propre tâche de children.js d'abord : voir near), qui garde ainsi
    // ses coches ; les autres prennent _2, _3… dans l'ordre de la journée. Sans réglage des parents, rien ne change.
    var same={}, ids=[], hidden=cfg.hidden||[];
    t.forEach(function(task){
      task.scope=task.scope||"daily";
      task.gate=!!blockInfo(task.block).gate && !task.optional && !(restDay && task.block==="avant19");
      var id=task.block+"_"+(task.key!=null?task.key:taskKey(task.label));
      if(!hasKey(same, id)){ same[id]=[]; ids.push(id); }
      same[id].push(task);
    });
    ids.forEach(function(id){
      var g=same[id], first=-1, n=2, i;
      for(i=0;i<g.length && first<0;i++){ if(away.indexOf(g[i])===-1 && near.indexOf(g[i])===-1) first=i; }
      for(i=0;i<g.length && first<0;i++){ if(away.indexOf(g[i])===-1) first=i; }
      if(first<0) first=0;
      for(i=0;i<g.length;i++) g[i].id=i===first?id:id+"_"+(n++);
    });
    t.forEach(function(task){
      if(!task.own && !task.conf && hidden.indexOf(task.id)!==-1) task.hidden=true;   // tâche commune masquée pour cet enfant (page d'avant)
    });
    var live=houseLive(cfg.key);
    return t.filter(function(task){ return (opts.keepHidden || !task.hidden) && !(task.fallback && live); });
  }

  // Toutes les tâches d'un enfant, pour la page des réglages, dans l'ordre de la journée (tous les jours confondus) :
  // [{x : la tâche au format des réglages, i : sa place dans la liste de l'enfant (-1 : tâche commune telle qu'au départ),
  //   item : la tâche commune (sinon null), hidden : masquée par la page d'avant, pos : rang dans la journée}].
  // Une tâche commune modifiée a une ligne, son entrée en cours au jour td (AAAA-MM-JJ, aujourd'hui par défaut ; voir pickEntry),
  // sinon sa dernière entrée finie (à la page de la montrer comme retirée). Le lave-vaisselle n'y est pas (tuile de la maison).
  function allTasks(cfgRaw, td){
    var cfg=kidCfg(cfgRaw), own=cfg.own||[], ovr=overrides(own), hid=cfg.hidden||[], out=[], cur={}, r;
    td=td||ymd(now());
    for(r in ovr){ if(hasKey(ovr, r)) cur[r]=pickEntry(ovr[r], td); }
    CATALOG.forEach(function(item, p){
      if(item.own){
        own.forEach(function(x, i){
          if(x.b!==item.own || atHome(x)) return;
          if(x.r && hasKey(cur, x.r) && cur[x.r]!==x) return;   // une autre entrée de cette tâche commune la représente
          out.push({x:x, i:i, item:catItem(x.r), pos:p+(i+1)/1000});
        });
        return;
      }
      if(item.special==="fallback") return;
      var ov=hasKey(cur, item.r)?cur[item.r]:null, x;
      if(ov){ if(ov.b===item.b) out.push({x:ov, i:own.indexOf(ov), item:item, pos:p}); return; }
      x=catDefault(item, cfg);
      if(x) out.push({x:x, i:-1, item:item, pos:p, hidden:hid.indexOf(x.b+"_"+x.k)!==-1});
    });
    return out;
  }
  // La tâche x (au format des réglages) tombe-t-elle ce jour-là pour cet enfant ?
  function entryOnDay(cfgRaw, x, day){
    var cfg=kidCfg(cfgRaw), dow=day.getDay(), school=dayState(day,cfg).school;
    return entryOn(x, dow, ymd(day), school, dayState(addDays(day,1),cfg).school, dow===0||dow===6);
  }

  // ---- Mémorisation des coches ----
  // Valeur d'une coche = "AAAA-MM-JJ HH:MM" (jour et heure où elle a été cochée).
  // Période : le jour, ou le week-end entier pour les tâches « 1 fois ce week-end ».
  function periodKey(task, today){ return task.scope==="weekend" ? weekendKey(today) : ymd(today); }
  function weekendKey(d){ return "WE-"+isoWeekKey(d); }
  function stamp(today, real){ var n=real?new Date():now(); return ymd(today)+" "+pad2(n.getHours())+":"+pad2(n.getMinutes()); }
  // En mode test (?date=…), version "v2t" : jamais envoyées à la base, effacées au chargement normal suivant
  function storageKey(child, task, today){ return "chores:"+child+":"+VERSION+(qs("date")?"t":"")+":"+periodKey(task,today)+":"+task.id; }
  // Mode test (?date=…) : coches gardées sur l'appareil, pour ne pas écrire de fausses dates dans la base
  // (sauf &sync=1 sur un serveur local, pour tester la synchro elle-même).
  var LOCALHOST=/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  function testSync(){ return LOCALHOST && qs("sync")==="1"; }
  function synced(child){ return !!(window.Sync && window.Sync.active(child)) && (!qs("date") || testSync()); }

  // L'état de la maison est branché pour cet enfant (connecté + déjà reçu au moins une fois)
  function houseLive(child){
    return !!(child && window.House && synced(child) && window.House.live(child));
  }

  function doneValue(child, task, today){
    if(task.house) return null;   // tâche de la maison : « à faire » tant que l'état le demande, elle disparaît ensuite
    if(synced(child)) return window.Sync.get(periodKey(task,today), child, task.id);
    try{ return localStorage.getItem(storageKey(child,task,today)); }catch(e){ return null; }
  }
  function isDone(child, task, today){ return !!doneValue(child,task,today); }
  function setDone(child, task, today, v){
    if(task.house){ if(v && window.House) window.House.complete(task); return; }
    if(synced(child)){ window.Sync.set(periodKey(task,today), child, task.id, v?stamp(today,!qs("date")):null); return; }
    var val=v?stamp(today):null;
    try{ if(val) localStorage.setItem(storageKey(child,task,today),val); else localStorage.removeItem(storageKey(child,task,today)); }catch(e){}
  }

  // Heure à laquelle une tâche ponctuelle a été donnée : son identifiant commence par l'heure de création (en base 36)
  function givenAt(id){
    var t=parseInt(String(id).slice(0,8),36);
    if(!(t>1500000000000 && t<4000000000000)) return "";
    var d=new Date(t);
    return pad2(d.getHours())+":"+pad2(d.getMinutes());
  }
  // Comparaison des libellés comme sur la page des parents (shop.js, norm) : sans majuscules ni accents, trait d'union = espace
  var ACC={"à":"a","â":"a","ä":"a","é":"e","è":"e","ê":"e","ë":"e","î":"i","ï":"i","ô":"o","ö":"o","ù":"u","û":"u","ü":"u","ç":"c","œ":"oe","æ":"ae","ÿ":"y"};
  // « demandée à 18:40 » le jour même ; donnée un autre jour : « demandée hier à 21:05 », « demandée le 14/11 à 21:05 »
  function askedText(id, day){
    var t=parseInt(String(id).slice(0,8),36);
    if(!(t>1500000000000 && t<4000000000000)) return "";
    var d=new Date(t), hm=pad2(d.getHours())+":"+pad2(d.getMinutes()), ds=ymd(d);
    if(ds===ymd(day)) return "demandée à "+hm;
    if(ds===ymd(addDays(day,-1))) return "demandée hier à "+hm;
    return "demandée le "+pad2(d.getDate())+"/"+pad2(d.getMonth()+1)+" à "+hm;
  }
  function sameText(s){
    var t=String(s).toLowerCase(), out="", i, c;
    for(i=0;i<t.length;i++){ c=t.charAt(i); out+=ACC[c]||c; }
    return out.replace(/[-'’\s]+/g," ").replace(/^ | $/g,"");
  }

  // Tâches ponctuelles du jour pour cet enfant : /extra/<jour>/<enfant>_<id> = "1|libellé" (1 = avant l'écran, 0 = facultative).
  // La coche est une coche ordinaire (/done/<jour>/<enfant>/ponctuel_<id>) : mêmes règles, même affichage.
  // La même tâche redonnée le même jour (ou en plus de celle de sa journée, « regular ») est une autre tâche, avec sa coche :
  // elle se voit à part (« 2e fois aujourd'hui · demandée à 18:40 »), même si la première est faite.
  function extraTasks(child, today, regular){
    if(!window.Sync || !synced(child)) return [];
    var g=window.Sync.getGroup("extra", ymd(today)), keys=[], out=[], k, i, m, v, p, optional, count={}, inDay={}, nl;
    (regular||[]).forEach(function(t){ inDay[sameText(t.raw||t.label)]=1; });
    for(k in g){ if(Object.prototype.hasOwnProperty.call(g,k)) keys.push(k); }
    keys.sort();   // l'identifiant commence par l'heure de création : ordre de création
    for(i=0;i<keys.length;i++){
      m=/^([a-z]+)_([a-z0-9]+)$/.exec(keys[i]);
      if(!m || m[1]!==child) continue;
      v=String(g[keys[i]]); p=v.indexOf("|");
      optional=(p===1 && v.charAt(0)==="0");
      var label=p===1?v.slice(2):v;
      if(!label) continue;
      nl=sameText(label);
      count[nl]=(count[nl]||0)+1;
      out.push({block:"ponctuel", emoji:"⭐", label:esc(label), scope:"daily", optional:optional, gate:!optional, id:"ponctuel_"+m[2], extra:true,
                rank:count[nl], same:nl, at:askedText(m[2], today)});
    }
    out.forEach(function(t){
      var several=count[t.same]>1;
      if(!several && !inDay[t.same]) return;
      t.note=(several?(t.rank===1?"1re fois aujourd'hui":t.rank+"e fois aujourd'hui"):"En plus de celle de ma journée")+(t.at?" · "+t.at:"");
    });
    return out;
  }

  // Tâches à afficher : une tâche « 1 fois ce week-end » faite samedi disparaît dimanche.
  function visibleTasks(child, cfg, today, tomorrow){
    var td=ymd(today);
    var list=buildTasks(cfg,today,tomorrow).filter(function(t){
      if(t.scope!=="weekend") return true;
      var v=doneValue(child,t,today);
      return !(v && String(v).slice(0,10)<td);
    });
    var before=[];
    if(houseLive(child)) before=window.House.tasks(child, isRestDay(today));
    // ordre des blocs : la maison, puis les tâches ponctuelles, puis la journée habituelle
    return before.concat(extraTasks(child,today,list)).concat(list);
  }

  // La page déclare les enfants qu'elle affiche : reçoit les coches des autres appareils en direct.
  function watch(kids, today, onChange){
    var dow=today.getDay(), ps=[ymd(today)];
    if(dow===0||dow===6) ps.push(weekendKey(today));
    var test=!!qs("date"), uploaded=!!test;
    if(window.Sync && (!test || testSync())){
      window.Sync.watch(ps, kids, function(){
        if(!uploaded && window.Sync.ready()){ uploaded=true; uploadLocal(ps, kids); }
        if(onChange) onChange();
      }, ["extra", "config"]);   // tâches ponctuelles, réglages des parents (sport, ses tâches, journée sans écran)
    }
    if(!test) pruneLocal(ps);   // mode test : on ne fait pas le ménage du vrai jour
  }
  // Coches faites sur l'appareil avant sa connexion : envoyées à la base, puis retirées de l'appareil
  function uploadLocal(ps, kids){
    try{
      var moves=[], i, k, p;
      for(i=0;i<localStorage.length;i++){
        k=localStorage.key(i);
        if(!k || k.indexOf("chores:")!==0) continue;
        p=k.split(":");   // chores:<enfant>:<version>:<période>:<tâche>
        if(p.length===5 && p[2]===VERSION && ps.indexOf(p[3])!==-1 && kids.indexOf(p[1])!==-1 && synced(p[1])) moves.push(p.concat([k]));
      }
      for(i=0;i<moves.length;i++){
        var m=moves[i], v=localStorage.getItem(m[5]);
        if(v && !window.Sync.get(m[3], m[1], m[4])) window.Sync.set(m[3], m[1], m[4], v);
        localStorage.removeItem(m[5]);
      }
    }catch(e){}
  }
  // Ménage du stockage de l'appareil : on ne garde que les coches du jour / du week-end en cours
  function pruneLocal(ps){
    try{
      var drop=[], i, k, p;
      for(i=0;i<localStorage.length;i++){
        k=localStorage.key(i);
        if(!k || k.indexOf("chores:")!==0) continue;
        p=k.split(":");
        if(p[2]!==VERSION || ps.indexOf(p[3])===-1) drop.push(k);
      }
      for(i=0;i<drop.length;i++) localStorage.removeItem(drop[i]);
    }catch(e){}
  }

  // Petit message d'état de la synchro (null = rien à signaler)
  function syncBadge(child){
    if(window.LOAD_FAILED && (!window.Sync || !window.Sync.enabled)) return {k:"warn", t:"⚠️ La synchro n'a pas pu se charger : recharge la page.", link:location.pathname.split("/").pop()+location.search, lt:"Recharger"};
    if(!window.Sync) return null;
    var st=window.Sync.state(child), n=st.n;
    var who=st.role==="famille"?"toute la famille":((window.CHILDREN||{})[st.role]||{}).name||st.role;
    if(st.k==="out") return {k:"warn", t:"🔒 Appareil pas connecté : les coches restent sur cet appareil.", link:"connexion.html", lt:"Connecter"};
    if(st.k==="other") return {k:"warn", t:"🔒 Cet appareil est connecté pour "+who+" : cette page n'est pas partagée.", link:"connexion.html", lt:"Changer"};
    if(st.k==="denied") return {k:"warn", t:"⛔ La base refuse l'accès à cet appareil.", link:"connexion.html", lt:"Reconnecter"};
    if(st.k==="config") return {k:"warn", t:"⚙️ Réglage Firebase à revoir (clé API) : les coches attendent sur l'appareil."+(n?" ("+n+")":"")};
    if(st.k==="offline") return {k:"info", t:"📴 Pas de réseau"+(n?" : "+(n>1?n+" coches partiront":"1 coche partira")+" dès que possible.":".")};
    return null;
  }

  // ---- Petit GET JSON sans fetch ----
  function getJSON(url, ms, ok, ko){
    try{
      var x=new XMLHttpRequest();
      x.open("GET",url,true);
      x.timeout=ms;
      x.onload=function(){ var j; try{ j=JSON.parse(x.responseText); }catch(e){ if(ko) ko(); return; } ok(j); };
      x.onerror=function(){ if(ko) ko(); };
      x.ontimeout=function(){ if(ko) ko(); };
      x.send();
    }catch(e){ if(ko) ko(); }
  }

  // ---- Mise à jour auto des vacances via open data officiel (Grenoble) ----
  var VAC_CACHE_KEY="vacCacheGrenoble";
  function localYMD(dt){
    try{ return new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(dt); }
    catch(e){ return ymd(dt); }
  }
  function rangesFromRecords(recs){
    var out=[];
    recs.forEach(function(r){
      if(!r.description) return;
      if(!(/vacances/i.test(r.description) || /pont/i.test(r.description))) return;
      if(r.population==="Enseignants") return;
      if(!r.start_date || !r.end_date) return;
      var s=new Date(r.start_date), e=new Date(r.end_date);
      if(isNaN(s.getTime())||isNaN(e.getTime())) return;
      if(e-s <= 0) return;
      out.push([localYMD(s), localYMD(addDays(e,-1))]);
    });
    return out;
  }
  function useVac(ranges, onUpdate){
    if(ranges && ranges.length>=4){ VAC=VAC_FALLBACK.concat(ranges); if(onUpdate) onUpdate(); }
  }
  function refreshVac(onUpdate){
    var cached=null;
    try{ cached=JSON.parse(localStorage.getItem(VAC_CACHE_KEY)||"null"); }catch(e){}
    if(cached && cached.ranges){ useVac(cached.ranges,onUpdate); }
    if(cached && (Date.now()-cached.ts < 45*86400000)) return;
    var url="https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-calendrier-scolaire/records?limit=80&order_by="+encodeURIComponent("start_date desc")+"&where="+encodeURIComponent('location="Grenoble"');
    getJSON(url,6000,function(j){
      var ranges=rangesFromRecords(j.results||[]);
      if(ranges.length>=4){
        try{ localStorage.setItem(VAC_CACHE_KEY, JSON.stringify({ts:Date.now(), ranges:ranges})); }catch(e){}
        useVac(ranges,onUpdate);
      }
    });
  }


  // ---- Météo (Chindrieux 73310) via Open-Meteo, sans clé API ----
  var WX_LAT=45.81948, WX_LON=5.85024, WX_CACHE="wxChindrieux3";
  function wxInfo(c){
    if(c===0) return {e:"☀️",l:"Ensoleillé"};
    if(c===1) return {e:"🌤️",l:"Plutôt ensoleillé"};
    if(c===2) return {e:"⛅",l:"Variable"};
    if(c===3) return {e:"☁️",l:"Couvert"};
    if(c===45||c===48) return {e:"🌫️",l:"Brouillard"};
    if(c>=51&&c<=57) return {e:"🌦️",l:"Bruine"};
    if(c>=61&&c<=67) return {e:"🌧️",l:"Pluie"};
    if(c>=71&&c<=77) return {e:"🌨️",l:"Neige"};
    if(c>=80&&c<=82) return {e:"🌦️",l:"Averses"};
    if(c>=85&&c<=86) return {e:"🌨️",l:"Averses de neige"};
    if(c>=95) return {e:"⛈️",l:"Orage"};
    return {e:"🌡️",l:""};
  }
  function wxRainy(c,p,sum){ return (p!=null && p>=30) || (sum!=null && sum>=1) || (c>=51 && c<=99); }
  function wxSnow(c){ return (c>=71&&c<=77)||(c>=85&&c<=86); }
  function wxHint(d){
    if(wxSnow(d.code)) return "Neige ❄️ — habille-toi très chaud + bottes.";
    var tmax=d.tmax, h;
    if(tmax<5) h="Très froid 🥶 — gros manteau, bonnet, gants.";
    else if(tmax<12) h="Froid 🧥 — manteau + pull.";
    else if(tmax<18) h="Frais — pull ou veste.";
    else if(tmax<25) h="Doux 👕 — t-shirt + une petite veste.";
    else h="Chaud ☀️ — t-shirt, short, pense à boire.";
    if(d.am!=null && d.pm!=null && Math.abs(d.pm-d.am)>=8) h+=" Grosse différence entre le matin et l'après-midi : habille-toi en couches.";
    if(wxRainy(d.code,d.p,d.sum)) h+=" ☔ Et prends un k-way, il peut pleuvoir.";
    return h;
  }
  function num(x){ var n=parseFloat(x); return isNaN(n)?null:Math.round(n*10)/10; }
  // transforme la réponse Open-Meteo en une liste de jours (aujourd'hui, demain)
  function wxDays(j){
    var d=j.daily, hr=j.hourly||{}, out=[], i;
    for(i=0;i<d.time.length;i++){
      var t=hr.temperature_2m;
      out.push({
        code:+d.weather_code[i],
        tmax:Math.round(d.temperature_2m_max[i]), tmin:Math.round(d.temperature_2m_min[i]),
        p:num(d.precipitation_probability_max&&d.precipitation_probability_max[i]),
        sum:num(d.precipitation_sum&&d.precipitation_sum[i]),
        am:(t&&t[i*24+8]!=null)?Math.round(t[i*24+8]):null,
        pm:(t&&t[i*24+15]!=null)?Math.round(t[i*24+15]):null
      });
    }
    return out;
  }
  function loadWeather(dayKey, cb){
    try{ var cc=JSON.parse(localStorage.getItem(WX_CACHE)||"null");
      if(cc && cc.day===dayKey && (Date.now()-cc.ts<3*3600000)){ cb(cc.days); return; } }catch(e){}
    var url="https://api.open-meteo.com/v1/forecast?latitude="+WX_LAT+"&longitude="+WX_LON+
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum"+
      "&hourly=temperature_2m&timezone=Europe%2FParis&forecast_days=2";
    getJSON(url,7000,function(j){
      if(j&&j.daily&&j.daily.time&&j.daily.time.length){
        var days=wxDays(j);
        try{ localStorage.setItem(WX_CACHE, JSON.stringify({ts:Date.now(), day:dayKey, days:days})); }catch(e){}
        cb(days);
      } else { cb(null); }
    },function(){ cb(null); });
  }
  // HTML de la carte météo (aujourd'hui + demain, matin / après-midi, conseil pour demain)
  function renderWeather(days){
    function cell(d,when){
      var w=wxInfo(d.code);
      var rain=wxRainy(d.code,d.p,d.sum)?(' · ☔ '+(d.p!=null?d.p+'%':'pluie')):'';
      var split=(d.am!=null&&d.pm!=null)?('<span class="wx-split">Matin <b>'+d.am+'°</b> · Après-midi <b>'+d.pm+'°</b></span>'):('<span class="wx-temp">'+d.tmax+'° / '+d.tmin+'°</span>');
      return '<div class="wx-cell"><span class="wx-when">'+when+'</span><span class="wx-emoji">'+w.e+'</span>'+split+
        '<span class="wx-extra">'+w.l+rain+'</span></div>';
    }
    var hasTom=days.length>1, tom=hasTom?days[1]:days[0];
    return '<div class="wx-title">🌤️ La météo pour s\'habiller</div>'+
      '<div class="wx-row">'+cell(days[0],"Aujourd'hui")+(hasTom?cell(days[1],"Demain"):'')+'</div>'+
      '<div class="wx-hint">👕 <b>Demain</b> : '+wxHint(tom)+'</div>';
  }

  // ---- Feu écran + bandeau horaire (communs tablette et téléphone) ----
  // ban : journée sans écran décidée par les parents (motif, éventuellement vide), null sinon : elle l'emporte sur les tâches faites
  function screenStatus(h, gateLeft, ban){
    if(h>=19) return {k:"off", t:"📵 Plus d'écran", s:"Il est 19 h passées"+(gateLeft>0?" — il restait "+gateLeft+" tâche"+(gateLeft>1?"s":""):"")};
    if(ban!=null) return {k:"red", t:"📵 Pas d'écran aujourd'hui", s:NO_BAN+(ban?" : "+esc(ban):"")+(gateLeft>0?" · encore "+gateLeft+" tâche"+(gateLeft>1?"s":"")+" à faire":"")};
    if(gateLeft>0){
      var s="Encore "+gateLeft+" tâche"+(gateLeft>1?"s":"")+" à faire";
      if(h>=18) s+=" — fin à 19 h (encore "+Math.round((19-h)*60)+" min)";
      return {k:"red", t:"⛔ Pas encore d'écran", s:s};
    }
    return {k:"green", t:"✅ Écran OK", s:"Jusqu'à 19 h"};
  }
  function timeBanner(h, rest){
    if(h>=21) return {k:"warn", t:"🌙 Lumière éteinte"};
    if(h>=20.5) return {k:"warn", t:"🛏️ Au lit — lecture 30 min"};
    if(h>=19) return {k:"warn", t:"📵 Plus d'écran"};
    if(h>=18) return {k:"info", t:rest?"🚿 18 h-19 h : douche, pyjama et vêtements avant 19 h":"🚿 18 h-19 h : douche, pyjama et vêtements, puis écran jusqu'à 19 h"};
    return null;
  }

  // ---- Lien vers une page d'exercices, avec retour automatique ----
  function dateParams(){
    var d=qs("date"), t=qs("time"), sy=qs("sync"), x="";
    if(d) x+="&date="+encodeURIComponent(d);
    if(t) x+="&time="+encodeURIComponent(t);
    if(sy) x+="&sync="+encodeURIComponent(sy);
    return x;
  }
  function linkTo(href, back){
    var page=location.pathname.split("/").pop()||"index.html";
    return href+"&back="+encodeURIComponent(back||(page+location.search))+dateParams();
  }

  window.Chores = {
    DAY_NAMES:DAY_NAMES, MONTHS:MONTHS, RULES:RULES, BLOCKS:BLOCKS,
    now:now, addDays:addDays, dateKey:dateKey, pad2:pad2, ymd:ymd,
    dayState:dayState, vacName:vacName, buildTasks:buildTasks, visibleTasks:visibleTasks, isRestDay:isRestDay, houseLive:houseLive,
    isDone:isDone, setDone:setDone, doneValue:doneValue, watch:watch, syncBadge:syncBadge,
    getJSON:getJSON, refreshVac:refreshVac,
    loadWeather:loadWeather, renderWeather:renderWeather,
    screenStatus:screenStatus, timeBanner:timeBanner,
    linkTo:linkTo, dateParams:dateParams, qs:qs, storageKey:storageKey,
    // réglages des parents (reglages.js, sport.js, bilan.js)
    kidCfg:kidCfg, defaultOwn:defaultOwn, taskKey:taskKey, confSig:confSig, screenBan:screenBan, banKey:banKey,
    esc:esc, extraTasks:extraTasks, givenAt:givenAt, periodKey:periodKey, weekendKey:weekendKey, sameText:sameText,
    CATALOG:CATALOG, catDefault:catDefault, allTasks:allTasks, entryOnDay:entryOnDay, sportText:sportText, dur:dur,
    SPORT_NUM:SPORT_NUM, SPORT_DEF:SPORT_DEF, EXO_SEC:EXO_SEC, EXOS:EXOS, OWN_BLOCKS:OWN_BLOCKS, NO_BAN:NO_BAN
  };
})();
