(async function(){
  var EASE='cubic-bezier(.2,.9,.2,1)',BACK='cubic-bezier(.34,1.56,.64,1)';
  // RM: no decorative motion. True when Windows asks for reduced motion, or when the person turns on Low RAM mode (set below, once the settings are read).
  var RM0=!!(window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches),RM=RM0;
  var $=function(id){return document.getElementById(id)};
  function ls(k){try{return localStorage.getItem(k)}catch(e){return null}}
  function lset(k,v){try{localStorage.setItem(k,v)}catch(e){}}
  function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
  function uid(p){return p+Date.now().toString(36)+Math.random().toString(36).slice(2,7)}
  function tween(node,frames,opts){if(RM||!node||!node.animate)return null;try{return node.animate(frames,opts)}catch(e){return null}}
  // after a list is redrawn its rows are new elements: hover styles land at once instead of sweeping in again
  function snap(n){if(!n)return;n.classList.add('xsnap');clearTimeout(n._snapT);n._snapT=setTimeout(function(){n.classList.remove('xsnap')},140)}
  function all(root,sel){return Array.prototype.slice.call(root.querySelectorAll(sel))}
  var SVG_CHECK='<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 7.4l3 3 6-7"/></svg>';
  var SVG_X='<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg>';
  var SVG_CHEV='<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M3 1l4 4-4 4"/></svg>';

  var board=$('board'),items=[],col=null,pending=new Map(),chain={},dirty=false,flashId=null,armId=null,armTimer=0,focusKey=null,togKey=null,setBadge=null;
  var prevRatio={},prevOk={},bars=[],lastCount='',virtualShut=false,query='',rawQ='';
  var W=window.widget||null,S={};
  try{S=W?await W.load():{items:JSON.parse(ls('todowidget.items')||'[]'),prefs:JSON.parse(ls('todowidget.prefs')||'{}')}}catch(e){S={}}
  if(!S||typeof S!=='object')S={};
  items=Array.isArray(S.items)?S.items:[];
  var prefs=S.prefs&&typeof S.prefs==='object'?S.prefs:{};
  if(prefs.lowRam===true){RM=true;document.documentElement.classList.add('lowram')}
  if(window.TWI)TWI.start(prefs.lang);
  var ANDROID=!!(W&&W.android),OVERLAY=!!(W&&W.overlay);
  if(ANDROID){
    document.documentElement.classList.add('android');
    if(!OVERLAY){document.documentElement.classList.remove('widget');document.documentElement.classList.add('solid','page')}
  }
  var showDone=prefs.showDone!==false;
  function isP(x){return x&&x.type==='project'}
  function isW(x){return x&&x.type==='work'}
  function isT(x){return x&&x.type!=='project'&&x.type!=='work'&&typeof x.text==='string'}
  function byCreated(a,b){return (a.created||0)-(b.created||0)}
  var workList=[],moveId=null;
  var SVG_FOLDER='<svg class="wico" viewBox="0 0 16 14" aria-hidden="true"><path d="M1.5 2.5h4.5l1.5 2h7v7h-13z"/></svg>';
  var SVG_MOVE='<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7h9M8 3.5L11.5 7 8 10.5"/></svg>';
  // Every project lives in a Work (folder). Projects without one are put in the first Work.
  function fixWorks(){
    var works=items.filter(isW).sort(byCreated),ids={};works.forEach(function(w){ids[w.id]=1});
    var loose=items.filter(function(p){return isP(p)&&(!p.work||!ids[p.work])});
    if(!loose.length)return false;
    var w=works[0];
    if(!w){
      var first=Math.min.apply(null,loose.map(function(p){return p.created||Date.now()}));
      w={id:uid('w'),type:'work',name:'Work 1',created:first-1,collapsed:false};items.push(w);
    }
    loose.forEach(function(p){p.work=w.id});
    return true;
  }
  function projDone(p){
    var ts=items.filter(function(t){return isT(t)&&t.project===p.id});
    return ts.length?ts.every(function(t){return t.done}):!!p.done;
  }

  /* ---------- storage ---------- */
  var saveT=0;
  function syncFoot(){$('foot').hidden=$('toggleDone').hidden&&$('clearDone').hidden&&!$('status').textContent}
  function status(msg){$('status').textContent=msg||'';syncFoot()}
  var lastJson={},tomb=prefs.tomb&&typeof prefs.tomb==='object'?prefs.tomb:{};
  function bare(x){var c=Object.assign({},x);delete c.u;return JSON.stringify(c)}
  function remember(){lastJson={};items.forEach(function(x){if(x&&x.id)lastJson[x.id]=bare(x)})}
  remember();
  // Every saved change gets a time stamp (u); every removed item leaves a record (tomb).
  function stamp(){
    var now=Date.now(),seen={},dirtyTomb=false;
    items.forEach(function(x){
      if(!x||!x.id)return;seen[x.id]=1;
      var j=bare(x);
      if(lastJson[x.id]!==j){lastJson[x.id]=j;x.u=now}
      if(tomb[x.id]){delete tomb[x.id];dirtyTomb=true}
    });
    Object.keys(lastJson).forEach(function(id){if(!seen[id]){delete lastJson[id];tomb[id]=now;dirtyTomb=true}});
    Object.keys(tomb).forEach(function(id){if(now-tomb[id]>90*864e5){delete tomb[id];dirtyTomb=true}});
    if(dirtyTomb)setPref('tomb',tomb);
  }
  function flushItems(){
    stamp();
    saveT=0;var copy=JSON.parse(JSON.stringify(items));
    if(W){W.saveItems(copy)}else{lset('todowidget.items',JSON.stringify(copy))}
  }
  function persist(){if(!saveT)saveT=setTimeout(flushItems,120)}
  function save(){persist()}
  function drop(){persist()}
  function setPref(k,v){prefs[k]=v;if(W){W.setPref(k,v)}else{lset('todowidget.prefs',JSON.stringify(prefs))}}
  window.addEventListener('beforeunload',function(){if(saveT){clearTimeout(saveT);flushItems()}});
  if(W&&W.onImport)W.onImport(function(add){
    if(!Array.isArray(add))return;var n=0;
    add.forEach(function(x){if(isP(x)||isT(x)||isW(x)){items.push(x);n++}});
    if(n){persist();render()}
  });

  /* ---------- effects ---------- */
  function burst(x,y,colors,n,power){
    if(RM)return;var fx=$('fx');
    for(var i=0;i<n;i++){
      var s=el('i','shard'),a=Math.random()*Math.PI*2,d=power*(.45+Math.random()),w=5+Math.random()*9;
      s.style.cssText='left:'+x+'px;top:'+y+'px;width:'+w+'px;height:'+(w*.42)+'px;background:'+colors[i%colors.length];
      fx.append(s);
      var an=tween(s,[{transform:'translate(-50%,-50%) skewX(-20deg)',opacity:1},{transform:'translate(calc(-50% + '+(Math.cos(a)*d).toFixed(1)+'px),calc(-50% + '+(Math.sin(a)*d).toFixed(1)+'px)) rotate('+Math.round(Math.random()*540-270)+'deg) skewX(-20deg) scale(.3)',opacity:0}],{duration:520+Math.random()*300,easing:'cubic-bezier(.1,.8,.3,1)',fill:'forwards'});
      if(an){an.onfinish=(function(x){return function(){x.remove()}})(s)}else{s.remove()}
    }
  }
  function mid(node){var r=node.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]}
  function exit(nodes,after,up){
    if(RM||!nodes.length){after();return}
    var to=up?'translateY(-8px) scaleY(.6)':'translateX(48px) skewX(-10deg)';
    nodes.forEach(function(n,i){n.style.pointerEvents='none';tween(n,[{opacity:1,transform:'none'},{opacity:0,transform:to}],{duration:up?150:200,delay:up?Math.min(i,8)*14:0,easing:'ease-in',fill:'forwards'})});
    setTimeout(after,up?150+Math.min(nodes.length,9)*14:185);
  }

  /* ---------- rendering ---------- */
  function hl(text){
    var span=el('span');
    if(!query){span.textContent=text;return span}
    var low=text.toLowerCase(),i=0,j;
    while((j=low.indexOf(query,i))>=0){if(j>i)span.append(text.slice(i,j));span.append(el('mark',null,text.slice(j,j+query.length)));i=j+query.length}
    if(i<text.length)span.append(text.slice(i));
    return span;
  }
  function inlineEdit(node,value,cls,label,onSave){
    var e=el('input',cls);e.type='text';e.maxLength=300;e.value=value;e.setAttribute('aria-label',label);
    var finished=false;
    function finish(keep){
      if(finished)return;finished=true;
      var v=e.value.trim();if(keep&&v&&v!==value)onSave(v);
      e.value='';render(true);
    }
    e.onkeydown=function(ev){if(ev.key==='Enter'){ev.preventDefault();finish(true)}else if(ev.key==='Escape'){finish(false)}};
    e.onblur=function(){finish(true)};
    node.replaceWith(e);e.focus();e.select();
  }
  function row(t){
    var li=el('li','item'+(t.done?' done':'')+(t.id===flashId?' flash':''));li.dataset.id='t'+t.id;
    var c=el('button','check');c.type='button';c.dataset.k='c'+t.id;
    c.setAttribute('role','checkbox');c.setAttribute('aria-checked',t.done?'true':'false');c.setAttribute('aria-label',(t.done?'ยกเลิกติ๊ก: ':'ติ๊กว่าเสร็จ: ')+t.text);
    c.innerHTML=SVG_CHECK;
    c.onclick=function(){
      var m=mid(c);t.done=!t.done;t.doneAt=t.done?Date.now():null;flashId=t.done?t.id:null;save(t);render(true);
      if(t.done)burst(m[0],m[1],['#e60022','#fff','#ff3347'],8,38);
    };
    var tx=el('button','text');tx.type='button';tx.title='คลิกเพื่อแก้ไข';tx.append(hl(t.text));
    tx.onclick=function(){inlineEdit(tx,t.text,'edit','แก้ไขงาน',function(v){t.text=v;save(t)})};
    var d=el('button','del');d.type='button';d.setAttribute('aria-label','ลบ: '+t.text);d.innerHTML=SVG_X;
    d.onclick=function(){exit([li],function(){var undo=snapItems();items=items.filter(function(x){return x.id!==t.id});drop(t.id);render(true);toast('ลบงานแล้ว',undo)})};
    li.append(c,tx,d);if(window.TWX)TWX.row(li,t);return li;
  }
  function section(p,tasks,shown,searching,cheer){
    var byNew=function(a,b){return (a.created||0)-(b.created||0)},byDone=function(a,b){return (b.doneAt||0)-(a.doneAt||0)};
    var doneN=tasks.filter(function(t){return t.done}).length;
    var open=shown.filter(function(t){return !t.done}).sort(window.TWX?TWX.sort:byNew),done=shown.filter(function(t){return t.done}).sort(byDone);
    var key=p.id||'_gen',ratio=tasks.length?doneN/tasks.length:0;
    var complete=tasks.length?doneN===tasks.length:!!p.done,was=prevOk[key];prevOk[key]=complete;
    var shut=!!p.collapsed&&!searching;
    if(was===false&&complete)cheer.push(key);
    var sec=el('section','proj');
    var head=el('div','phead'+(complete?' ok':'')+(was===false&&complete?' okin':'')+(was===true&&!complete?' okout':''));head.dataset.id='h'+key;
    var bg=el('span','pbg'),bar=el('i');bar.style.width=((prevRatio[key]||0)*100)+'%';bg.append(el('b'),el('s'),bar);bars.push([bar,ratio]);prevRatio[key]=ratio;
    var pc=el('button','pcheck');pc.type='button';pc.dataset.k='p'+key;pc.innerHTML=SVG_CHECK;
    pc.setAttribute('role','checkbox');pc.setAttribute('aria-checked',complete?'true':'false');
    pc.setAttribute('aria-label',(complete?'ยกเลิกติ๊กทั้งโปรเจกต์ ':'ติ๊กเสร็จทั้งโปรเจกต์ ')+p.name);pc.title=complete?'ยกเลิกติ๊กทั้งโปรเจกต์':'ติ๊กเสร็จทั้งโปรเจกต์';
    pc.onclick=function(){
      var to=!complete,now=Date.now();
      tasks.forEach(function(t){if(!!t.done!==to){t.done=to;t.doneAt=to?now:null;save(t)}});
      if(!p.virtual&&!!p.done!==to){p.done=to;save(p)}
      render(true);
    };
    var name;
    if(p.virtual){name=el('span','pname');name.append(hl(p.name))}
    else{
      name=el('button','pname');name.type='button';name.title='คลิกเพื่อเปลี่ยนชื่อ';name.append(hl(p.name));
      name.onclick=function(){inlineEdit(name,p.name,'pedit','ชื่อโปรเจกต์',function(v){p.name=v;save(p)})};
    }
    head.append(bg,pc,name,el('span','pcount',doneN+'/'+tasks.length));
    if(!p.virtual){
      var armed=armId===p.id,del=el('button','pdel'+(armed?' arm':''));del.type='button';del.dataset.k='d'+key;
      if(armed){del.textContent='ลบทั้งโปรเจกต์?'}else{del.innerHTML=SVG_X}
      del.setAttribute('aria-label',armed?('ยืนยันลบโปรเจกต์ '+p.name+' และงานทั้งหมดในนั้น'):('ลบโปรเจกต์ '+p.name));
      del.onclick=function(){
        clearTimeout(armTimer);
        if(armId!==p.id){armId=p.id;armTimer=setTimeout(function(){armId=null;render()},3500);render(true);return}
        armId=null;
        exit(all(sec,'[data-id]'),function(){
          var undo=snapItems(),gone=items.filter(function(x){return x.id===p.id||(isT(x)&&x.project===p.id)});
          items=items.filter(function(x){return gone.indexOf(x)<0});
          gone.forEach(function(x){drop(x.id)});render(true);toast('ลบโปรเจกต์ “'+p.name+'” แล้ว',undo);
        });
      };
      if(!searching&&workList.length>1){
        var mv=el('button','pdel pmv');mv.type='button';mv.innerHTML=SVG_MOVE;mv.dataset.k='m'+key;
        mv.setAttribute('aria-label','ย้ายโปรเจกต์ '+p.name+' ไป Work อื่น');mv.title='ย้ายไป Work อื่น';
        mv.setAttribute('aria-expanded',moveId===p.id?'true':'false');
        mv.onclick=function(){moveId=moveId===p.id?null:p.id;focusKey='m'+key;render(true)};
        head.append(mv);
      }
      head.append(del);
    }
    if(!searching){
      var tog=el('button','ptog');tog.type='button';tog.innerHTML=SVG_CHEV;tog.dataset.k='g'+key;
      tog.setAttribute('aria-expanded',shut?'false':'true');tog.setAttribute('aria-label',(shut?'กางโปรเจกต์ ':'พับโปรเจกต์ ')+p.name);
      tog.onclick=function(){
        var flip=function(){if(p.virtual){virtualShut=!virtualShut}else{p.collapsed=!p.collapsed;save(p)}togKey=key;focusKey='g'+key;render(true)};
        if(shut){flip()}else{exit(all(sec,'.item,.padd'),flip,true)}
      };
      head.append(tog);
    }
    sec.append(head);
    if(!p.virtual&&moveId===p.id&&workList.length>1){
      var mrow=el('div','pmove');mrow.dataset.id='v'+key;mrow.append(el('span',null,'ย้ายไป'));
      workList.forEach(function(w){
        if(w.id===p.work)return;
        var b=el('button','wchip',w.name);b.type='button';
        b.onclick=function(){p.work=w.id;p.created=Date.now();save(p);moveId=null;render(true)};
        mrow.append(b);
      });
      sec.append(mrow);
    }
    if(!shut){
      var ul=el('ul','list');ul.setAttribute('aria-label','งานใน '+p.name);
      ul.append.apply(ul,open.concat(showDone||searching?done:[]).map(row));
      sec.append(ul);
      if(!p.virtual&&!searching){
        var f=el('form','padd'),inp=el('input');inp.type='text';inp.maxLength=300;inp.autocomplete='off';f.dataset.id='f'+key;
        inp.placeholder='+ เพิ่มงาน แล้วกด Enter';inp.setAttribute('aria-label','เพิ่มงานใน '+p.name);inp.dataset.k='a'+p.id;
        f.onsubmit=function(ev){
          ev.preventDefault();var v=inp.value.trim();if(!v)return;
          var t={id:uid('t'),text:v,done:false,created:Date.now(),doneAt:null,project:p.id};
          items.push(t);save(t);inp.value='';focusKey='a'+p.id;render(true);
        };
        f.append(inp);sec.append(f);
      }
    }
    return sec;
  }
  function workSection(w,ps,inner,searching){
    var shut=!!w.collapsed&&!searching,doneP=ps.filter(projDone).length,ok=ps.length>0&&doneP===ps.length;
    var sec=el('section','work'),head=el('div','whead'+(ok?' ok':''));head.dataset.id='w'+w.id;
    var bg=el('span','wbg');
    var name=el('button','wname');name.type='button';name.title='คลิกเพื่อเปลี่ยนชื่อ';name.append(hl(w.name));
    name.onclick=function(){inlineEdit(name,w.name,'pedit wedit','ชื่อ Work',function(v){w.name=v;save(w)})};
    var ico=el('span','wicon');ico.innerHTML=SVG_FOLDER;
    var cnt=el('span','wcount',doneP+'/'+ps.length);cnt.title='โปรเจกต์ที่เสร็จแล้ว';
    var armed=armId===w.id,del=el('button','pdel'+(armed?' arm':''));del.type='button';del.dataset.k='dW'+w.id;
    if(armed){del.textContent='ลบทั้ง Work?'}else{del.innerHTML=SVG_X}
    del.setAttribute('aria-label',armed?('ยืนยันลบ '+w.name+' พร้อมโปรเจกต์และงานทั้งหมดในนั้น'):('ลบ '+w.name));
    del.onclick=function(){
      clearTimeout(armTimer);
      if(armId!==w.id){armId=w.id;armTimer=setTimeout(function(){armId=null;render()},3500);render(true);return}
      armId=null;
      exit(all(sec,'[data-id]'),function(){
        var undo=snapItems(),pids={};ps.forEach(function(p){pids[p.id]=1});
        items=items.filter(function(x){return !(x.id===w.id||(isP(x)&&x.work===w.id)||(isT(x)&&pids[x.project]))});
        persist();render(true);toast('ลบ “'+w.name+'” แล้ว',undo);
      });
    };
    head.append(bg,ico,name,cnt,del);
    if(!searching){
      var tog=el('button','ptog');tog.type='button';tog.innerHTML=SVG_CHEV;tog.dataset.k='gW'+w.id;
      tog.setAttribute('aria-expanded',shut?'false':'true');tog.setAttribute('aria-label',(shut?'กาง ':'พับ ')+w.name);
      tog.onclick=function(){
        var flip=function(){w.collapsed=!w.collapsed;save(w);togKey='W'+w.id;focusKey='gW'+w.id;render(true)};
        if(shut){flip()}else{exit(all(sec,'.wbody [data-id]'),flip,true)}
      };
      head.append(tog);
    }
    sec.append(head);
    if(!shut){
      var body=el('div','wbody');body.append.apply(body,inner);
      if(!searching){
        var nb=el('button','newproj sm','+ โปรเจกต์ใหม่');nb.type='button';nb.dataset.id='n'+w.id;nb.dataset.k='n'+w.id;
        nb.onclick=function(){
          var p={id:uid('p'),type:'project',name:'Project '+(ps.length+1),created:Date.now(),collapsed:false,work:w.id};
          items.push(p);save(p);focusKey='a'+p.id;render(true);
          var f=board.querySelector('[data-id="f'+p.id+'"]');if(f)f.scrollIntoView({block:'nearest',behavior:RM?'auto':'smooth'});
        };
        body.append(nb);
      }
      sec.append(body);
    }
    return sec;
  }
  function render(force){
    var ae=document.activeElement;
    if(!force&&ae&&ae.tagName==='INPUT'&&board.contains(ae)&&ae.value){dirty=true;return}
    dirty=false;
    var key=focusKey||(ae&&ae.dataset&&board.contains(ae)?ae.dataset.k:null);focusKey=null;
    var before=null;
    if(!RM){before={};all(board,'[data-id]').forEach(function(e){before[e.dataset.id]=e.getBoundingClientRect().top})}
    if(fixWorks())persist();
    var projects=items.filter(isP).sort(byCreated),works=items.filter(isW).sort(byCreated);workList=works;
    var tasks=items.filter(isT),ids={},secs=[],cheer=[],searching=!!query||!!(window.TWX&&TWX.filtering&&TWX.filtering());bars=[];
    projects.forEach(function(p){ids[p.id]=1});
    var orphans=tasks.filter(function(t){return !t.project||!ids[t.project]});
    function add(into,p,list,showAll){
      var shown=list;
      if(searching&&!showAll){
        var nameHit=p.name.toLowerCase().indexOf(query)>=0;
        shown=nameHit?list:list.filter(function(t){return t.text.toLowerCase().indexOf(query)>=0});
        if(!nameHit&&!shown.length)return;
      }
      if(window.TWX&&TWX.filtering&&TWX.filtering()){shown=shown.filter(TWX.pass);if(!shown.length)return}
      into.push(section(p,list,shown,searching,cheer));
    }
    if(orphans.length)add(secs,{id:null,name:'ทั่วไป',virtual:true,collapsed:virtualShut},orphans,false);
    works.forEach(function(w){
      var ps=projects.filter(function(p){return p.work===w.id}),inner=[];
      var wHit=searching&&w.name.toLowerCase().indexOf(query)>=0;
      ps.forEach(function(p){add(inner,p,tasks.filter(function(t){return t.project===p.id}),wHit)});
      if(searching&&!wHit&&!inner.length)return;
      secs.push(workSection(w,ps,inner,searching));
    });
    board.replaceChildren.apply(board,secs);snap(board);
    flashId=null;
    if(key){var f=board.querySelector('[data-k="'+(window.CSS&&CSS.escape?CSS.escape(key):key)+'"]');if(f)f.focus({preventScroll:true})}
    if(before){
      var moves=all(board,'[data-id]').map(function(e){return [e,e.getBoundingClientRect().top]}),fresh=0;
      moves.forEach(function(m){
        var e=m[0],id=e.dataset.id;
        if(id in before){var dy=before[id]-m[1];if(Math.abs(dy)>1)tween(e,[{transform:'translateY('+dy+'px)'},{transform:'translateY(0)'}],{duration:420,easing:BACK})}
        else{tween(e,[{opacity:0,transform:'translateX(-38px) skewX(-10deg) scale(.94)'},{opacity:1,transform:'none'}],{duration:460,delay:Math.min(fresh++,14)*40,easing:BACK,fill:'backwards'})}
      });
    }
    if(togKey){
      var tg=board.querySelector('[data-k="g'+togKey+'"]');togKey=null;
      if(tg){var openNow=tg.getAttribute('aria-expanded')==='true';tween(tg.firstElementChild,[{transform:'rotate('+(openNow?0:90)+'deg)'},{transform:'rotate('+(openNow?90:0)+'deg)'}],{duration:340,easing:BACK})}
    }
    bars.forEach(function(b){b[0].style.width=(b[1]*100)+'%'});
    cheer.forEach(function(k){var n=board.querySelector('[data-id="h'+k+'"] .pcheck');if(n){var m=mid(n);burst(m[0],m[1],['#22e06b','#fff','#b9ff7a','#0fae4e'],22,110)}});
    if(cheer.length)mascotSay('จบไปอีกหนึ่งโปรเจกต์ เยี่ยมมาก!');
    var doneN=tasks.filter(function(t){return t.done}).length,total=tasks.length,ct=total?(doneN+'/'+total):'';
    $('count').textContent=ct;$('count').classList.toggle('all',total>0&&doneN===total);
    $('count').setAttribute('aria-label',total?('เสร็จ '+doneN+' จาก '+total+' งาน'):'');
    if(ct&&lastCount&&ct!==lastCount)tween($('count'),[{transform:'skewX(-10deg) scale(1.45)'},{transform:'skewX(-10deg) scale(1)'}],{duration:380,easing:BACK});
    lastCount=ct;
    $('empty').hidden=secs.length>0;
    $('empty').textContent=searching?('ไม่พบ “'+rawQ+'” ในชื่อ Work โปรเจกต์ หรืองาน'):'ยังไม่มี Work กดปุ่มด้านล่างเพื่อสร้าง Work แรก';
    $('toggleDone').textContent=showDone?'ซ่อนงานที่เสร็จ':'แสดงงานที่เสร็จ';
    $('toggleDone').hidden=$('clearDone').hidden=doneN===0;
    syncFoot();
  }
  board.addEventListener('focusout',function(){if(dirty)setTimeout(function(){render()},0)});

  $('newProj').onclick=function(){
    if(query)closeSearch();
    var w={id:uid('w'),type:'work',name:'Work '+(items.filter(isW).length+1),created:Date.now(),collapsed:false};
    items.push(w);save(w);focusKey='n'+w.id;render(true);
    var h=board.querySelector('[data-id="n'+w.id+'"]');if(h)h.scrollIntoView({block:'nearest',behavior:RM?'auto':'smooth'});
  };
  $('toggleDone').onclick=function(){showDone=!showDone;setPref('showDone',showDone);render(true)};
  $('clearDone').onclick=function(){
    exit(all(board,'.item.done'),function(){
      var undo=snapItems(),gone=items.filter(function(t){return isT(t)&&t.done});
      items=items.filter(function(t){return gone.indexOf(t)<0});
      gone.forEach(function(t){drop(t.id)});render(true);toast('ลบงานที่เสร็จ '+gone.length+' งานแล้ว',undo);
    });
  };

  /* ---------- search ---------- */
  function setQuery(v){rawQ=v.trim();var n=rawQ.toLowerCase();if(n===query)return;query=n;render(true);renderSongs()}
  function openSearch(){
    if(mini)setMini(false,true);
    var s=$('search');
    if(s.hidden){s.hidden=false;tween(s,[{opacity:0,transform:'translateY(-14px) scaleY(.4)'},{opacity:1,transform:'none'}],{duration:360,easing:BACK})}
    $('searchBtn').setAttribute('aria-pressed','true');$('q').focus();$('q').select();
  }
  function closeSearch(){
    var s=$('search');$('q').value='';setQuery('');$('searchBtn').setAttribute('aria-pressed','false');
    if(s.hidden)return;
    var a=tween(s,[{opacity:1,transform:'none'},{opacity:0,transform:'translateY(-10px) scaleY(.4)'}],{duration:170,easing:'ease-in'});
    if(a){a.onfinish=function(){s.hidden=true}}else{s.hidden=true}
  }
  $('searchBtn').onclick=function(){if($('search').hidden){openSearch()}else{closeSearch()}};
  $('search').addEventListener('submit',function(ev){ev.preventDefault()});
  $('q').addEventListener('input',function(){setQuery(this.value)});
  $('q').addEventListener('keydown',function(ev){if(ev.key==='Escape'){ev.preventDefault();closeSearch();$('searchBtn').focus()}});
  $('qClear').onclick=function(){closeSearch();$('searchBtn').focus()};
  document.addEventListener('keydown',function(ev){
    if((ev.ctrlKey||ev.metaKey)&&!ev.altKey&&ev.key&&ev.key.toLowerCase()==='f'){ev.preventDefault();openSearch();return}
    if(ev.target&&ev.target.tagName==='INPUT')return;
    if(ev.key==='/'){ev.preventDefault();openSearch();return}
    if(ev.target&&ev.target.closest&&ev.target.closest('.plist'))return;
    if(ev.key!=='ArrowDown'&&ev.key!=='ArrowUp')return;
    var list=all(board,'.check');if(!list.length)return;
    var down=ev.key==='ArrowDown',i=list.indexOf(document.activeElement);
    i=i<0?(down?0:list.length-1):(i+(down?1:-1)+list.length)%list.length;
    list[i].focus();list[i].scrollIntoView({block:'nearest'});ev.preventDefault();
  });

  render(true);

  /* ---------- player: YouTube links, direct audio links, local files ---------- */
  var deck=$('deck'),disc=$('disc'),seek=$('seek'),volEl=$('vol'),audio=new Audio();
  var mode=null,ytId=null,ytLoaded=null,ytS=null,ytSeen=false,ytDone=false,ytOdd=0,ytWait=0,ytCmdAt=0,ytVolAt=0,ytVolT=0,ytVolV=0;
  var objUrl=null,blobCover=null,trackArtist='',wantPlay=false,stopping=false,seeking=false,muted=false,fadeT=0,curVol=0,hold=false;
  var vol=typeof prefs.vol==='number'&&prefs.vol>=0&&prefs.vol<=1?prefs.vol:.8;
  audio.loop=true;
  var NOTE=$('label').innerHTML;
  function msg(t){hold=true;$('songSub').textContent=t}
  function goal(){return muted?0:vol}

  /* one interface over the two players */
  function ytLive(){return mode==='yt'&&ytLoaded===ytId&&!!ytS}
  function ytCmd(name,arg){ytCmdAt=Date.now();W.yt.cmd(name,arg)}
  function ytVolSend(v){
    ytVolV=v;var n=Date.now();
    if(n-ytVolAt>=45){ytVolAt=n;clearTimeout(ytVolT);ytVolT=0;W.yt.cmd('vol',v)}
    else if(!ytVolT){ytVolT=setTimeout(function(){ytVolT=0;ytVolAt=Date.now();W.yt.cmd('vol',ytVolV)},45)}
  }
  function bPaused(){if(mode==='yt')return !(ytLive()&&ytS.has&&!ytS.paused);return audio.paused}
  function bPause(){if(mode==='yt'){if(ytLoaded)ytCmd('pause')}else{audio.pause()}}
  function bVol(v){curVol=v;if(mode==='yt'){if(ytLoaded)ytVolSend(v)}else{audio.volume=v}}
  function bTime(){
    if(mode!=='yt')return audio.currentTime||0;
    if(!ytLive())return pendSpot&&pendSpot.id===ytId&&pendSpot.user?pendSpot.t:0;
    var t=ytS.t+(ytS.paused?0:(Date.now()-ytS.at)/1000);
    return ytS.d?Math.min(t,ytS.d):t;
  }
  function bDur(){if(mode==='yt')return ytLive()?ytS.d:(pendSpot&&pendSpot.id===ytId?pendSpot.d:0);return isFinite(audio.duration)?audio.duration:0}
  function bSeek(t){if(mode==='yt'){if(ytLive()){ytCmd('seek',t);ytS.t=t;ytS.at=Date.now()}else if(pendSpot&&pendSpot.id===ytId){pendSpot.t=t;pendSpot.user=true}}else{try{audio.currentTime=t}catch(e){}}}

  function cancelFade(){clearTimeout(fadeT);fadeT=0}
  function fade(to,ms,done){
    cancelFade();
    // out of sight on the phone, timers run late: change the volume at once
    if(ANDROID&&document.hidden){bVol(Math.max(0,Math.min(1,to)));if(done)done();return}
    var from=curVol,t0=Date.now();
    (function step(){
      var k=Math.min(1,(Date.now()-t0)/ms),e=k*k*(3-2*k);
      bVol(Math.max(0,Math.min(1,from+(to-from)*e)));
      if(k<1){fadeT=setTimeout(step,16)}else{fadeT=0;if(done)done()}
    })();
  }
  function showVol(){
    volEl.value=muted?0:vol;volEl.style.setProperty('--p',((muted?0:vol)*100)+'%');
    var off=muted||vol===0;$('muteBtn').classList.toggle('off',off);
    $('muteBtn').setAttribute('aria-pressed',off?'true':'false');$('muteBtn').setAttribute('aria-label',off?'เปิดเสียง':'ปิดเสียง');
  }
  function setVol(v){vol=Math.max(0,Math.min(1,v));muted=false;setPref('vol',vol);showVol();if(!stopping){cancelFade();bVol(goal())}}
  volEl.addEventListener('input',function(){setVol(parseFloat(volEl.value)||0)});
  $('muteBtn').onclick=function(){
    if(vol===0){setVol(.6);return}
    muted=!muted;showVol();if(!stopping)fade(goal(),180);
  };
  deck.addEventListener('wheel',function(ev){ev.preventDefault();setVol(vol+(ev.deltaY<0?.05:-.05))},{passive:false});
  deck.addEventListener('pointermove',function(ev){var r=deck.getBoundingClientRect();deck.style.setProperty('--mx',(ev.clientX-r.left)+'px');deck.style.setProperty('--my',(ev.clientY-r.top)+'px')});
  curVol=goal();audio.volume=curVol;showVol();

  // The record turns as one animation that the compositor runs by itself; script only eases its speed up or down for a moment.
  var spinA=null,spinRate=0,spinGoal=0,spinRaf=0,lastT=0;
  function spinLoop(now){
    var dt=Math.min(.05,(now-lastT)/1000);lastT=now;
    spinRate+=(spinGoal-spinRate)*(1-Math.exp(-dt*2.4));
    if(Math.abs(spinGoal-spinRate)<.03)spinRate=spinGoal;
    if(spinRate<=0){spinA.pause()}else{spinA.updatePlaybackRate(spinRate);if(spinA.playState!=='running')spinA.play()}
    if(spinRate===spinGoal){spinRaf=0;return}
    spinRaf=requestAnimationFrame(spinLoop);
  }
  function spin(on){
    spinGoal=on&&!RM?1:0;
    if(!spinA){if(!spinGoal||!disc.animate)return;spinA=disc.animate([{transform:'rotate(0deg)'},{transform:'rotate(360deg)'}],{duration:2250,iterations:Infinity});spinA.pause()}
    if(!spinRaf){lastT=performance.now();spinRaf=requestAnimationFrame(spinLoop)}
  }
  // phone: tell the app what is playing, for the lock screen and the notification
  var npQ=false;
  function np(){
    if(!(W&&W.np)||npQ)return;npQ=true;
    Promise.resolve().then(function(){
      npQ=false;var ql=queue?getList(queue.list):null;
      W.np({mode:mode||'',playing:!!wantPlay,title:$('song').textContent||'',artist:trackArtist||'',list:ql?ql.name:'',id:mode==='yt'?(ytId||''):'',t:bTime(),d:bDur()});
    });
  }
  function ui(on){
    if(wantPlay===on)return;wantPlay=on;np();if(!on)spotSave(true);
    deck.classList.toggle('playing',on);spin(on);
    $('playIcon').setAttribute('d',on?'M3 2h8v10H3z':'M3 1.5l9 5.5-9 5.5z');
    $('playBtn').setAttribute('aria-label',on?'หยุดเพลง':'เล่นเพลง');
    tween($('playBtn').firstElementChild,[{transform:'skewX(10deg) scale(.3) rotate(-90deg)'},{transform:'skewX(10deg) scale(1) rotate(0)'}],{duration:320,easing:BACK});
  }
  function start(){
    if(!mode)return;stopping=false;hold=false;ui(true);
    if(mode==='yt'){
      if(!(W&&W.yt)){ui(false);msg('ลิงก์ YouTube เล่นได้เฉพาะในโปรแกรม TodoWidget');return}
      if(ytLoaded!==ytId){ytOpen();return}
      cancelFade();
      if(bPaused()){bVol(0);ytCmd('play');fade(goal(),320)}else{fade(goal(),220)}
      ytArm();
      return;
    }
    if(audio.paused){cancelFade();bVol(0);audio.play().then(function(){fade(goal(),300)},function(){bVol(goal());ui(false)})}
    else{fade(goal(),220)}
  }
  function stop(){stopping=true;ui(false);fade(0,240,function(){stopping=false;bPause();bVol(goal())})}
  function fmt(s){if(!isFinite(s))return '0:00';s=Math.floor(s);return Math.floor(s/60)+':'+('0'+s%60).slice(-2)}
  function sub(){
    if(hold||!mode)return;
    if(mode==='yt'&&wantPlay&&!ytSeen){$('songSub').textContent='กำลังโหลดจาก YouTube…';return}
    if(mode==='yt'&&ytLive()&&ytS.ad){$('songSub').textContent='กำลังข้ามโฆษณา…';return}
    $('songSub').textContent=(trackArtist?trackArtist+' · ':'')+fmt(bTime())+' / '+fmt(bDur())}
  function showSeek(){var d=bDur(),t=bTime();seek.max=d||1;if(!seeking)seek.value=t;seek.style.setProperty('--p',(d?(seeking?seek.value:t)/d*100:0)+'%')}
  function setCover(url,isBlob){
    if(blobCover){URL.revokeObjectURL(blobCover);blobCover=null}
    if(!url){$('label').innerHTML=NOTE;return}
    if(isBlob)blobCover=url;
    var im=new Image();im.alt='';im.onerror=function(){if(im.parentNode)$('label').innerHTML=NOTE};im.src=url;$('label').replaceChildren(im);
  }
  function discIn(){
    tween($('discBtn'),[{transform:'translateX(-50px) rotate(-160deg) scale(.7)',opacity:0},{transform:'none',opacity:1}],{duration:700,easing:BACK});
    tween($('song'),[{opacity:0,transform:'translateX(16px)'},{opacity:1,transform:'none'}],{duration:420,easing:BACK});
  }
  function switchTo(m){
    spotSave(true);cancelFade();stopping=false;hold=false;clearTimeout(ytWait);
    if(m==='yt'){audio.pause()}
    else if(ytLoaded){W.yt.cmd('stop');ytLoaded=null;ytS=null}
    mode=m;trackArtist='';curVol=goal();
    $('playBtn').disabled=false;seek.disabled=false;seek.value=0;seek.style.setProperty('--p','0%');
    syncMedia();np();
  }

  /* ----- YouTube: the program opens the real page out of sight and reports its state ----- */
  function parseYT(u){
    var x;try{x=new URL(u)}catch(e){return null}
    var h=x.hostname.toLowerCase().replace(/^(www|m|music)\./,''),id=null;
    if(h==='youtu.be'){id=x.pathname.slice(1).split('/')[0]}
    else if(h==='youtube.com'||h==='youtube-nocookie.com'){
      if(x.pathname==='/watch'){id=x.searchParams.get('v')}
      else{var m=x.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/?#]+)/);if(m)id=m[1]}
    }
    return id&&/^[\w-]{11}$/.test(id)?id:null;
  }
  function ytUrl(id){return 'https://www.youtube.com/watch?v='+id}
  function ytFail(text){clearTimeout(ytWait);cancelFade();stopping=false;ui(false);msg(text)}
  function ytArm(){
    clearTimeout(ytWait);if(ytSeen)return;
    ytWait=setTimeout(function(){if(mode==='yt'&&wantPlay&&!ytSeen){ytCmd('pause');ytFail('YouTube โหลดไม่ขึ้น เช็กอินเทอร์เน็ตแล้วกดเล่นอีกครั้ง')}},30000);
  }
  function ytOpen(){
    ytLoaded=ytId;ytS=null;ytSeen=false;ytDone=false;ytOdd=0;curVol=goal();ytCmdAt=Date.now();
    $('songSub').textContent='กำลังโหลดจาก YouTube…';
    // a song starts from its beginning; where it stopped last time is offered in a toast (a spot the person set on the bar is taken as it is)
    var picked=!!(pendSpot&&pendSpot.id===ytId&&pendSpot.user),from=spotFor(ytId),idNow=ytId;
    W.yt.load(ytId,goal(),picked?from:0);W.yt.cmd('loop',!hasNext());ytArm();
    if(from>0&&!picked){
      spotHold=Date.now()+12000;
      toast('ฟังต่อจาก '+fmt(from)+'?',function(){if(ytId!==idNow)return;spotHold=0;if(ytLive()&&ytS.has){bSeek(from)}else{W.yt.load(idNow,goal(),from)}},'ฟังต่อ',12000);
    }
  }
  function onYT(s){
    if(mode!=='yt'||!ytLoaded||ytLoaded!==ytId||!s)return;
    if(s.fail){if(s.id===ytId)ytFail('เปิด YouTube ไม่ได้ เช็กอินเทอร์เน็ตแล้วกดเล่นอีกครั้ง');return}
    // the page was closed while the song sat paused, and is opening again at the same second
    if(s.reload){if(s.id===ytId){ytSeen=false;ytDone=false;ytOdd=0;ytCmdAt=Date.now();$('songSub').textContent='กำลังโหลดจาก YouTube…';ytArm()}return}
    if(s.id&&s.id!==ytId&&!s.ad)return;
    s.at=Date.now();ytS=s;
    if(s.ended&&!s.ad){if(!ytDone){ytDone=true;spotDrop(ytId);onEnded()}return}
    if(s.err&&s.paused&&!s.ad){if(!hold)ytFail('YouTube เล่นคลิปนี้ไม่ได้: '+s.err);return}
    if(s.title&&s.id===ytId&&!s.ad){
      if($('song').textContent!==s.title){$('song').textContent=s.title;np()}
      if(s.artist&&trackArtist!==s.artist){trackArtist=s.artist;np()}
      var last=prefs.last||{};
      if(last.title!==s.title||last.artist!==trackArtist)setPref('last',{url:ytUrl(ytId),title:s.title,artist:trackArtist});
      noteTitle('yt:'+ytId,s.title,s.artist||'',s.d);
    }
    var settled=Date.now()-ytCmdAt>2000&&!stopping&&!fadeT;
    if(!s.paused){
      ytSeen=true;clearTimeout(ytWait);
      if(wantPlay){ytOdd=0}else if(settled&&++ytOdd>=3){ytOdd=0;ui(true)}
    }else if(ytSeen){
      if(!wantPlay){ytOdd=0}else if(settled&&++ytOdd>=3){ytOdd=0;ui(false);W.yt.cmd('pause')}
    }
    showSeek();sub();if(!s.paused&&!s.ad)spotSave(false);
  }
  if(W&&W.yt)W.yt.onState(onYT);
  function playYT(id,autoplay,meta){
    switchTo('yt');ytId=id;
    $('song').textContent=(meta&&meta.title)||'กำลังเปิดเพลง…';trackArtist=(meta&&meta.artist)||'';
    setCover('https://i.ytimg.com/vi/'+id+'/mqdefault.jpg');
    $('songSub').textContent=trackArtist||'YouTube';showSeek();
    if(autoplay){discIn();setPref('last',{url:ytUrl(id),title:(meta&&meta.title)||'',artist:trackArtist});start()}else{ui(false)}
    np();
  }

  /* ----- direct audio links and local files ----- */
  var AUDIO_EXT=/\.(mp3|m4a|aac|wav|ogg|oga|flac|opus|webm)$/i;
  function playUrl(u,title){
    switchTo('audio');
    if(objUrl){URL.revokeObjectURL(objUrl);objUrl=null}
    audio.src=u;$('song').textContent=title||'เพลงจากลิงก์';setCover(null);showSeek();discIn();
    setPref('last',{url:u,title:title||'',artist:''});
    start();np();
  }
  function u32(b,o){return (b[o]<<24|b[o+1]<<16|b[o+2]<<8|b[o+3])>>>0}
  function ss(b,o){return (b[o]&127)<<21|(b[o+1]&127)<<14|(b[o+2]&127)<<7|(b[o+3]&127)}
  function txt(d){var enc=['iso-8859-1','utf-16','utf-16be','utf-8'][d[0]]||'utf-8';try{return new TextDecoder(enc).decode(d.subarray(1)).replace(/\0/g,'').trim()}catch(e){return ''}}
  function pic(d){
    var enc=d[0],i=1,mime='';
    while(i<d.length&&d[i]){mime+=String.fromCharCode(d[i]);i++}
    i+=2;
    if(enc===1||enc===2){while(i+1<d.length&&(d[i]||d[i+1]))i+=2;i+=2}else{while(i<d.length&&d[i])i++;i++}
    if(i>=d.length)return null;
    if(!/^image\/(jpeg|jpg|png|webp|gif)$/i.test(mime))mime='image/jpeg';
    return URL.createObjectURL(new Blob([d.slice(i)],{type:mime}));
  }
  async function readTags(f){
    var h=new Uint8Array(await f.slice(0,10).arrayBuffer()),out={};
    if(h[0]!==0x49||h[1]!==0x44||h[2]!==0x33||h[3]<3)return out;
    var ver=h[3],size=ss(h,6);
    var b=new Uint8Array(await f.slice(10,10+Math.min(size,12e6)).arrayBuffer()),o=0;
    if(h[5]&0x40)o=ver===4?ss(b,0):u32(b,0)+4;
    while(o+10<=b.length){
      var id=String.fromCharCode(b[o],b[o+1],b[o+2],b[o+3]);if(!/^[A-Z0-9]{4}$/.test(id))break;
      var n=ver===4?ss(b,o+4):u32(b,o+4);o+=10;if(n<=0||o+n>b.length)break;
      var d=b.subarray(o,o+n);
      if(id==='TIT2')out.title=txt(d);else if(id==='TPE1')out.artist=txt(d);else if(id==='APIC'&&!out.cover)out.cover=pic(d);
      o+=n;
    }
    return out;
  }
  function loadFile(f){
    if(!f)return;
    if(!/^audio\//.test(f.type)&&!AUDIO_EXT.test(f.name)){msg('ไฟล์นี้ไม่ใช่ไฟล์เพลง ลองไฟล์ .mp3 .m4a .wav หรือ .ogg');return}
    switchTo('audio');queue=null;
    if(objUrl)URL.revokeObjectURL(objUrl);
    var url=objUrl=URL.createObjectURL(f);
    $('song').textContent=f.name.replace(/\.[^.]+$/,'');setCover(null);
    audio.src=url;showSeek();discIn();
    start();syncLoop();renderSongs();
    readTags(f).then(function(t){
      if(objUrl!==url||mode!=='audio'){if(t.cover)URL.revokeObjectURL(t.cover);return}
      if(t.title)$('song').textContent=t.title;
      trackArtist=t.artist||'';setCover(t.cover,true);sub();np();
    }).catch(function(){});
  }
  audio.addEventListener('play',function(){if(mode==='audio'&&!stopping)ui(true)});
  audio.addEventListener('pause',function(){if(mode==='audio'&&!stopping)ui(false)});
  audio.addEventListener('timeupdate',function(){if(mode==='audio'){showSeek();sub()}});
  audio.addEventListener('loadedmetadata',function(){if(mode==='audio'){showSeek();sub();if(queue&&queue.key&&queue.key.indexOf('url:')===0)noteTitle(queue.key,'','',audio.duration)}});
  audio.addEventListener('ended',function(){if(mode==='audio')onEnded()});
  audio.addEventListener('error',function(){if(mode==='audio'&&audio.getAttribute('src')){cancelFade();stopping=false;ui(false);msg('เล่นเพลงนี้ไม่ได้ ลองลิงก์หรือไฟล์ .mp3 อื่น')}});
  setInterval(function(){if(mode==='yt'&&ytLive()&&!document.hidden){showSeek();sub()}},500);
  seek.addEventListener('pointerdown',function(){seeking=true});
  seek.addEventListener('pointerup',function(){setTimeout(function(){seeking=false},60)});
  seek.addEventListener('input',function(){seeking=true;showSeek()});
  seek.addEventListener('change',function(){var v=parseFloat(seek.value)||0;seeking=false;bSeek(v);showSeek()});
  $('playBtn').onclick=function(){if(wantPlay){stop()}else{start()}};
  $('fileBtn').onclick=function(){$('audioFile').click()};
  $('discBtn').onclick=function(){$('link').focus()};
  $('audioFile').onchange=function(){loadFile(this.files&&this.files[0]);this.value=''};
  $('linkForm').addEventListener('submit',function(ev){
    ev.preventDefault();var inp=$('link');
    if(window.TWX&&TWX.songSearch&&TWX.songSearch(inp.value))return;
    if(loadLink(inp.value)){inp.value='';inp.blur()}else{inp.select()}
  });
  document.addEventListener('dragover',function(ev){ev.preventDefault();deck.classList.add('over')});
  document.addEventListener('dragleave',function(ev){if(!ev.relatedTarget)deck.classList.remove('over')});
  document.addEventListener('drop',function(ev){
    ev.preventDefault();deck.classList.remove('over');
    var dt=ev.dataTransfer;if(!dt)return;
    if(dt.files&&dt.files[0]){loadFile(dt.files[0]);return}
    var s=dt.getData('text/uri-list')||dt.getData('text/plain')||'';
    if(/^https?:\/\//i.test(s.trim()))loadLink(s.split(/\s/)[0]);
  });
  document.addEventListener('paste',function(ev){
    if(ev.target&&ev.target.tagName==='INPUT')return;
    var s=((ev.clipboardData&&ev.clipboardData.getData('text'))||'').trim();
    if(/^https?:\/\//i.test(s)){ev.preventDefault();loadLink(s)}
  });

  /* ---------- playlists ---------- */
  var SVG_STAR='<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1.6l1.7 3.5 3.8.5-2.8 2.7.7 3.8L7 10.3 3.6 12.1l.7-3.8L1.5 5.6l3.8-.5z"/></svg>';
  var SVG_PLUS='<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1v8M1 5h8"/></svg>';
  var SVG_MORE='<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 5h.01M5 5h.01M8.5 5h.01"/></svg>';
  var FAV='fav';
  var music=prefs.music&&typeof prefs.music==='object'&&Array.isArray(prefs.music.lists)?prefs.music:{lists:[]};
  music.lists=music.lists.filter(function(l){return l&&typeof l.id==='string'&&Array.isArray(l.songs)});
  if(!music.lists.length)music.lists.push({id:uid('l'),name:'Playlist 1',songs:[]});
  if(music.open===undefined)music.open=true;
  if(music.repeat!=='one')music.repeat='all';
  music.shuffle=!!music.shuffle;
  var viewId=music.view===FAV||music.lists.some(function(l){return l.id===music.view})?music.view:music.lists[0].id;
  var queue=null,musicT=0,noClick=false,hist=[],tabScroll=0,showNow=false;
  /* ----- where the listening stopped. The song that was on when the program closed opens at the same second,
     and anything ten minutes or longer (a mix, a podcast) remembers its own spot whenever it is played again. ----- */
  var spots=(prefs.spots&&typeof prefs.spots==='object')?prefs.spots:{},bootSpot=(prefs.resume&&typeof prefs.resume==='object')?prefs.resume:null,pendSpot=null,spotAt=0,spotHold=0;
  function spotSave(force){
    if(mode!=='yt'||!ytLive()||!ytS.has||ytS.ad)return;
    var n=Date.now();if(!force&&n<spotHold)return;   // the old spot is still on offer: keep it until the person answers or the toast goes
    if(!force&&n-spotAt<10000)return;spotAt=n;
    var t=Math.floor(bTime()),d=Math.floor(bDur()),k='yt:'+ytId;if(!(d>0))return;
    var keep=t>5&&t<d-8;
    setPref('resume',{key:k,t:keep?t:0,d:d,at:n});
    if(d<600)return;
    if(keep){spots[k]={t:t,d:d,at:n};var ks=Object.keys(spots);if(ks.length>40){ks.sort(function(x,y){return spots[x].at-spots[y].at});delete spots[ks[0]]}}
    else if(spots[k]){delete spots[k]}else{return}
    setPref('spots',spots);
  }
  function spotDrop(id){var k='yt:'+id;if(pendSpot&&pendSpot.id===id)pendSpot=null;if(prefs.resume&&prefs.resume.key===k)setPref('resume',{key:k,t:0,d:0,at:Date.now()});if(spots[k]){delete spots[k];setPref('spots',spots)}}
  function spotFor(id){
    var k='yt:'+id,sp=pendSpot&&pendSpot.id===id?pendSpot:spots[k];pendSpot=null;
    return sp&&sp.t>5&&(!sp.d||sp.t<sp.d-8)?Math.floor(sp.t):0;
  }
  function bootResume(id){
    var k='yt:'+id,r=bootSpot;bootSpot=null;
    var sp=(r&&r.key===k&&r.t>5)?r:spots[k];
    if(!sp||!(sp.t>5)||(sp.d&&sp.t>=sp.d-8))return;
    pendSpot={id:id,t:sp.t,d:sp.d||0};showSeek();
    $('songSub').textContent='ครั้งก่อนฟังถึง '+fmt(sp.t)+(sp.d?' / '+fmt(sp.d):'')+' · กดเล่น';
  }
  var listsJson=JSON.stringify(music.lists);
  function saveMusic(){
    music.view=viewId;
    var j=JSON.stringify(music.lists);if(j!==listsJson){listsJson=j;setPref('musicAt',Date.now())}
    clearTimeout(musicT);musicT=setTimeout(function(){musicT=0;setPref('music',JSON.parse(JSON.stringify(music)))},150);
  }
  window.addEventListener('beforeunload',function(){if(musicT){clearTimeout(musicT);setPref('music',JSON.parse(JSON.stringify(music)))}});
  function snapMusic(){
    var copy=JSON.stringify(music),v=viewId;
    return function(){
      music=JSON.parse(copy);viewId=v===FAV||music.lists.some(function(l){return l.id===v})?v:music.lists[0].id;
      saveMusic();renderTabs();renderSongs();
    };
  }
  function songKey(s){return s.kind==='yt'?'yt:'+s.ytId:'url:'+s.url}
  function realList(id){for(var i=0;i<music.lists.length;i++)if(music.lists[i].id===id)return music.lists[i];return null}
  function favSongs(){var seen={},out=[];music.lists.forEach(function(l){l.songs.forEach(function(s){var k=songKey(s);if(s.fav&&!seen[k]){seen[k]=1;out.push(s)}})});return out}
  function getList(id){if(id===FAV)return {id:FAV,name:'เพลงที่ชอบ',songs:favSongs(),virtual:true};return realList(id)}
  function findSong(l,id){if(!l)return null;for(var i=0;i<l.songs.length;i++)if(l.songs[i].id===id)return l.songs[i];return null}
  function nowKey(){var s=queue?findSong(getList(queue.list),queue.song):null;return s?songKey(s):(queue&&queue.key)||null}
  function everySong(key,fn){music.lists.forEach(function(l){l.songs.forEach(function(s){if(songKey(s)===key)fn(s)})})}
  function setFav(key,on){everySong(key,function(s){s.fav=!!on});saveMusic()}
  function noteTitle(key,title,artist,dur){
    var changed=false;dur=Math.round(dur||0);
    everySong(key,function(s){
      if(title&&s.title!==title){s.title=title;changed=true}
      if(artist&&s.artist!==artist){s.artist=artist;changed=true}
      if(dur>1&&Math.abs((s.dur||0)-dur)>1){s.dur=dur;changed=true}
    });
    if(changed){saveMusic();renderSongs()}
  }
  function cloneSong(s){return {id:uid('s'),kind:s.kind,ytId:s.ytId,url:s.url,title:s.title||'',artist:s.artist||'',dur:s.dur||0,fav:!!s.fav}}
  function addSong(song,into){
    var l=into||realList(viewId)||music.lists[0],k=songKey(song),favOn=!into&&viewId===FAV;
    everySong(k,function(s){if(s.fav)favOn=true;if(!song.title&&s.title){song.title=s.title;song.artist=s.artist||'';song.dur=s.dur||0}});
    for(var i=0;i<l.songs.length;i++){if(songKey(l.songs[i])===k){if(favOn&&!l.songs[i].fav)setFav(k,true);return {list:l,song:l.songs[i],isNew:false}}}
    song.id=uid('s');song.fav=favOn;l.songs.push(song);saveMusic();
    return {list:l,song:song,isNew:true};
  }
  function repeatOne(){return music.repeat==='one'}
  function hasNext(){if(repeatOne())return false;var l=queue?getList(queue.list):null;return !!(l&&l.songs.length>1)}
  function queueList(){var l=queue?getList(queue.list):null;return l&&l.songs.length?l:getList(viewId)}
  function syncLoop(){
    var loop=!hasNext();audio.loop=loop;if(W&&W.yt)W.yt.cmd('loop',loop);
    var l=queueList(),can=!!(l&&l.songs.length&&(l.songs.length>1||!queue||!findSong(l,queue.song)));
    $('prevBtn').disabled=$('nextBtn').disabled=!can;
    if(W&&W.queue){
      var ql=queue?getList(queue.list):null,qi=-1;
      if(ql){for(var qk=0;qk<ql.songs.length;qk++)if(ql.songs[qk].id===queue.song)qi=qk}
      W.queue({name:ql?ql.name:'',index:qi,shuffle:!!music.shuffle,one:repeatOne(),songs:ql?ql.songs.filter(function(x){return x.kind==='yt'}).map(function(x){return {id:x.ytId,title:x.title||'',artist:x.artist||''}}):[],
        now:queue&&queue.key&&queue.key.indexOf('yt:')===0?queue.key.slice(3):''});
    }
    $('shufBtn').setAttribute('aria-pressed',music.shuffle?'true':'false');
    $('repBtn').setAttribute('aria-pressed',repeatOne()?'true':'false');
    np();
    $('repBtn').title=repeatOne()?'วนเพลงเดียว (กดเพื่อวนทั้งคิว)':'วนทั้งคิว (กดเพื่อวนเพลงเดียว)';
    $('repBtn').setAttribute('aria-label',$('repBtn').title);
  }
  function playSong(listId,songId,back){
    var l=getList(listId),s=findSong(l,songId);if(!s)return;
    if(!back&&queue&&queue.song&&(queue.list!==listId||queue.song!==songId)){hist.push({list:queue.list,song:queue.song});if(hist.length>60)hist.shift()}
    queue={list:listId,song:songId,key:songKey(s)};music.now={list:listId,song:songId};saveMusic();
    if(s.kind==='yt'){playYT(s.ytId,true,s)}else{playUrl(s.url,s.title)}
    showNow=true;syncLoop();renderSongs();
  }
  function step(dir){
    var l=queueList();if(!l||!l.songs.length)return;
    var n=l.songs.length,i=-1,j;
    if(queue&&queue.list===l.id){for(var k=0;k<n;k++)if(l.songs[k].id===queue.song)i=k}
    if(dir<0&&music.shuffle){
      while(hist.length){var h=hist.pop();if(findSong(getList(h.list),h.song)){playSong(h.list,h.song,true);return}}
    }
    if(music.shuffle&&n>1){do{j=Math.floor(Math.random()*n)}while(j===i)}
    else{j=i<0?0:(i+dir+n)%n}
    playSong(l.id,l.songs[j].id);
  }
  function onEnded(){if(hasNext())step(1)}
  function importPlaylist(listId){
    if(!(W&&W.yt&&W.yt.playlist)){toast('นำเข้าเพลย์ลิสต์ได้เฉพาะในโปรแกรม TodoWidget');return}
    toast('กำลังอ่านเพลย์ลิสต์จาก YouTube…',null,null,25000);
    W.yt.playlist(listId).then(function(r){
      if(!r||!r.songs||!r.songs.length){toast('อ่านเพลย์ลิสต์นี้ไม่ได้ อาจเป็นเพลย์ลิสต์ส่วนตัว');return}
      var undo=snapMusic(),l={id:uid('l'),name:String(r.title||'YouTube Playlist').slice(0,40),songs:[]};
      r.songs.forEach(function(v){
        if(!v||!/^[\w-]{11}$/.test(v.id))return;
        l.songs.push({id:uid('s'),kind:'yt',ytId:v.id,url:ytUrl(v.id),title:String(v.title||''),artist:String(v.author||''),dur:Math.round(v.dur||0),fav:false});
      });
      if(!l.songs.length){toast('อ่านเพลย์ลิสต์นี้ไม่ได้');return}
      music.lists.push(l);viewId=l.id;music.open=true;saveMusic();renderTabs();renderSongs();
      toast('นำเข้า '+l.songs.length+' เพลง เป็นเพลย์ลิสต์ “'+l.name+'”',undo);
    },function(){toast('อ่านเพลย์ลิสต์นี้ไม่ได้')});
  }
  function loadLink(raw){
    var u=(raw||'').trim();if(!u)return false;
    if(!/^https?:\/\//i.test(u))u='https://'+u;
    var X;try{X=new URL(u)}catch(e){msg('ลิงก์นี้อ่านไม่ได้ ลองคัดลอกใหม่อีกครั้ง');return false}
    var id=parseYT(u),song=null,listId=null;
    if(/(^|\.)youtube\.com$/i.test(X.hostname)){listId=X.searchParams.get('list');if(!listId||!/^[\w-]{10,64}$/.test(listId)||/^(RD|LL|WL)/.test(listId))listId=null}
    if(!id&&listId){importPlaylist(listId);return true}
    if(id){song={kind:'yt',ytId:id,url:ytUrl(id),title:'',artist:''}}
    else{
      if(!AUDIO_EXT.test(X.pathname)){msg('ยังไม่รองรับลิงก์นี้ ใช้ลิงก์ YouTube หรือลิงก์ไฟล์เพลง .mp3 ได้');return false}
      var name='';try{name=decodeURIComponent(X.pathname.split('/').pop()||'')}catch(e){}
      song={kind:'url',url:u,title:name.replace(/\.[^.]+$/,'')||'เพลงจากลิงก์',artist:''};
    }
    var ref=addSong(song);
    if(ref.isNew&&id&&W&&W.yt&&W.yt.info){W.yt.info(id).then(function(j){if(j&&j.title)noteTitle('yt:'+id,j.title,j.author||'')}).catch(function(){})}
    renderTabs();
    playSong(viewId===FAV?FAV:ref.list.id,ref.song.id);
    if(ref.isNew){var rows=$('songs').children,last=rows[rows.length-1];if(last){last.scrollIntoView({block:'nearest'});tween(last,[{opacity:0,transform:'translateX(-34px) skewX(-10deg)'},{opacity:1,transform:'none'}],{duration:420,easing:BACK})}}
    if(id&&listId)toast('ลิงก์นี้มาจากเพลย์ลิสต์ของ YouTube',function(){importPlaylist(listId)},'นำเข้าทั้งเพลย์ลิสต์',9000);
    return true;
  }

  function renameList(tab,l){
    var e=el('input','tedit');e.type='text';e.maxLength=40;e.value=l.name;e.setAttribute('aria-label','ชื่อเพลย์ลิสต์');
    var finished=false;
    function finish(keep){if(finished)return;finished=true;var v=e.value.trim();if(keep&&v&&v!==l.name){l.name=v;saveMusic()}renderTabs()}
    e.onkeydown=function(ev){if(ev.key==='Enter'){ev.preventDefault();finish(true)}else if(ev.key==='Escape'){finish(false)}};
    e.onblur=function(){finish(true)};
    tab.replaceWith(e);e.focus();e.select();
  }
  function selectList(id){viewId=id;music.open=true;saveMusic();renderTabs();renderSongs()}
  function listMenu(l,x,y){
    openMenu(x,y,[
      {head:l.name},
      {label:'เปลี่ยนชื่อ',run:function(){selectList(l.id);var t=$('tabs').querySelector('.tab[aria-selected="true"]');if(t)renameList(t,l)}},
      {label:'ทำสำเนาเพลย์ลิสต์',run:function(){var c={id:uid('l'),name:(l.name+' (สำเนา)').slice(0,40),songs:l.songs.map(cloneSong)};music.lists.splice(music.lists.indexOf(l)+1,0,c);selectList(c.id)}},
      {label:'เรียงตามชื่อเพลง',run:function(){var undo=snapMusic();l.songs.sort(function(a,b){return (a.title||'').localeCompare(b.title||'','th')});saveMusic();renderSongs();toast('เรียงตามชื่อเพลงแล้ว',undo)}},
      {label:'สุ่มลำดับเพลงใหม่',run:function(){var undo=snapMusic();for(var i=l.songs.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1)),t=l.songs[i];l.songs[i]=l.songs[j];l.songs[j]=t}saveMusic();renderSongs();toast('สุ่มลำดับเพลงแล้ว',undo)}},
      null,
      {label:'ลบเพลย์ลิสต์นี้',danger:true,run:function(){
        var undo=snapMusic();
        music.lists=music.lists.filter(function(x){return x.id!==l.id});
        if(queue&&queue.list===l.id)queue={list:null,song:null,key:queue.key};
        if(!music.lists.length)music.lists.push({id:uid('l'),name:'Playlist 1',songs:[]});
        if(viewId===l.id)viewId=music.lists[0].id;
        saveMusic();renderTabs();renderSongs();toast('ลบเพลย์ลิสต์ “'+l.name+'” แล้ว',undo);
      }}
    ]);
  }
  function songMenu(l,s,x,y){
    var k=songKey(s),others=music.lists.filter(function(o){return o.id!==l.id}),en=[];
    en.push({head:s.title||'เพลงนี้'});
    en.push({label:'เล่นเพลงนี้',run:function(){playSong(l.id,s.id)}});
    if(!l.virtual&&queue&&queue.list===l.id&&queue.song!==s.id&&findSong(l,queue.song)){
      en.push({label:'เล่นเป็นเพลงถัดไป',run:function(){
        var a=l.songs.indexOf(s);if(a<0)return;l.songs.splice(a,1);
        var c=l.songs.indexOf(findSong(l,queue.song));l.songs.splice(c+1,0,s);saveMusic();renderSongs();
      }});
    }
    en.push({label:s.fav?'เอาออกจากเพลงที่ชอบ':'เก็บเป็นเพลงที่ชอบ',run:function(){setFav(k,!s.fav);renderTabs();renderSongs()}});
    en.push({label:'คัดลอกลิงก์',run:function(){try{navigator.clipboard.writeText(s.url).then(function(){toast('คัดลอกลิงก์แล้ว')},function(){toast('คัดลอกไม่สำเร็จ')})}catch(e){toast('คัดลอกไม่สำเร็จ')}}});
    if(others.length){
      en.push(null,{head:'เพิ่มไปที่'});
      others.forEach(function(o){en.push({label:o.name,run:function(){var r=addSong(cloneSong(s),o);renderTabs();toast(r.isNew?('เพิ่มไปที่ “'+o.name+'” แล้ว'):('มีเพลงนี้ใน “'+o.name+'” อยู่แล้ว'))}})});
      if(!l.virtual){
        en.push({head:'ย้ายไปที่'});
        others.forEach(function(o){en.push({label:o.name,run:function(){
          var undo=snapMusic();addSong(cloneSong(s),o);var a=l.songs.indexOf(s);if(a>=0)l.songs.splice(a,1);
          saveMusic();renderTabs();renderSongs();toast('ย้ายไปที่ “'+o.name+'” แล้ว',undo);
        }})});
      }
    }
    en.push(null,{label:l.virtual?'เอาออกจากเพลงที่ชอบ':'ลบออกจากเพลย์ลิสต์',danger:true,run:function(){removeSong(l,s)}});
    openMenu(x,y,en);
  }
  function removeSong(l,s){
    var undo=snapMusic();
    if(l.virtual){setFav(songKey(s),false)}else{var at=l.songs.indexOf(s);if(at>=0)l.songs.splice(at,1);saveMusic()}
    renderTabs();renderSongs();toast(l.virtual?'เอาออกจากเพลงที่ชอบแล้ว':'ลบเพลงแล้ว',undo);
  }
  function renderTabs(){
    var box=$('tabs'),old=box.querySelector('.tscroll');if(old)tabScroll=old.scrollLeft;
    var tg=el('button','tico');tg.type='button';tg.innerHTML=SVG_CHEV;
    tg.setAttribute('aria-expanded',music.open?'true':'false');tg.setAttribute('aria-label',music.open?'พับเพลย์ลิสต์':'กางเพลย์ลิสต์');tg.title=music.open?'พับเพลย์ลิสต์':'กางเพลย์ลิสต์';
    tg.onclick=function(){music.open=!music.open;saveMusic();renderTabs();renderSongs()};
    var strip=el('div','tscroll');
    function tab(id,label,count,name){
      var b=el('button','tab');b.type='button';b.setAttribute('role','tab');b.setAttribute('aria-selected',viewId===id?'true':'false');
      b.setAttribute('aria-label',name+' '+count+' เพลง');
      b.append(el('span',null,label),el('i',null,String(count)));
      if(viewId===id&&id!==FAV)b.title='คลิกอีกครั้งเพื่อเปลี่ยนชื่อ คลิกขวาเพื่อดูคำสั่ง';
      b.onclick=function(){
        if(noClick)return;
        if(viewId===id&&id!==FAV&&music.open){renameList(b,realList(id));return}
        selectList(id);
      };
      if(id!==FAV)b.oncontextmenu=function(ev){ev.preventDefault();listMenu(realList(id),ev.clientX,ev.clientY)};
      return b;
    }
    strip.append(tab(FAV,'★',favSongs().length,'เพลงที่ชอบ'));
    music.lists.forEach(function(l){strip.append(tab(l.id,l.name,l.songs.length,l.name))});
    // the strip scrolls sideways: wheel, or press and drag
    strip.addEventListener('wheel',function(ev){
      if(strip.scrollWidth<=strip.clientWidth)return;
      ev.preventDefault();strip.scrollLeft+=Math.abs(ev.deltaY)>=Math.abs(ev.deltaX)?ev.deltaY:ev.deltaX;
    },{passive:false});
    strip.addEventListener('pointerdown',function(ev){
      if(ev.button!==0)return;
      var x0=ev.clientX,s0=strip.scrollLeft,moved=false;
      function mv(e){var dx=e.clientX-x0;if(!moved&&Math.abs(dx)<6)return;moved=true;strip.scrollLeft=s0-dx}
      function up(){window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);if(moved){noClick=true;setTimeout(function(){noClick=false},0)}}
      window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);
    });
    var add=el('button','tico');add.type='button';add.innerHTML=SVG_PLUS;add.setAttribute('aria-label','เพลย์ลิสต์ใหม่');add.title='เพลย์ลิสต์ใหม่';
    add.onclick=function(){
      var l={id:uid('l'),name:'Playlist '+(music.lists.length+1),songs:[]};
      music.lists.push(l);selectList(l.id);
      var t=$('tabs').querySelector('.tab[aria-selected="true"]');if(t)tween(t,[{opacity:0,transform:'scale(.6)'},{opacity:1,transform:'none'}],{duration:360,easing:BACK});
    };
    var nodes=[tg,strip,add];
    if(viewId!==FAV){
      var more=el('button','tico');more.type='button';more.innerHTML=SVG_MORE;more.setAttribute('aria-label','คำสั่งของเพลย์ลิสต์นี้');more.title='คำสั่งของเพลย์ลิสต์นี้';
      more.onclick=function(){var r=more.getBoundingClientRect();listMenu(realList(viewId),r.left-150,r.bottom+4)};
      nodes.push(more);
    }
    box.replaceChildren.apply(box,nodes);
    strip.scrollLeft=tabScroll;
    var sel=strip.querySelector('.tab[aria-selected="true"]');
    if(sel){
      var a=sel.offsetLeft,b2=a+sel.offsetWidth;
      if(a-10<strip.scrollLeft){strip.scrollLeft=a-10}else if(b2+10>strip.scrollLeft+strip.clientWidth){strip.scrollLeft=b2+10-strip.clientWidth}
    }
  }
  function bindDrag(li,l,from){
    li.addEventListener('pointerdown',function(ev){
      if(ev.button!==0||(ev.target.closest&&ev.target.closest('.sbtn')))return;
      if(ev.pointerType==='touch'&&!(ev.target.closest&&ev.target.closest('.snum')))return;
      var ul=li.parentNode,startY=ev.clientY,scroll0=ul.scrollTop,started=false,rows=null,h=0,to=from;
      function move(e){
        var dy=e.clientY-startY+(ul.scrollTop-scroll0);
        if(!started){
          if(Math.abs(dy)<6)return;
          started=true;rows=all(ul,'.srow');h=li.offsetHeight+4;li.classList.add('drag');
          try{li.setPointerCapture(ev.pointerId)}catch(x){}
        }
        to=Math.max(0,Math.min(rows.length-1,from+Math.round(dy/h)));
        li.style.transform='translateY('+dy+'px) scale(1.03)';
        rows.forEach(function(r,i){
          if(r===li)return;var sh=0;
          if(from<to&&i>from&&i<=to){sh=-h}else if(to<from&&i>=to&&i<from){sh=h}
          r.style.transform=sh?'translateY('+sh+'px)':'';
        });
        var rc=ul.getBoundingClientRect();
        if(e.clientY<rc.top+16){ul.scrollTop-=8}else if(e.clientY>rc.bottom-16){ul.scrollTop+=8}
      }
      function up(){
        window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);
        if(!started)return;
        noClick=true;setTimeout(function(){noClick=false},0);
        if(to!==from){var s=l.songs.splice(from,1)[0];l.songs.splice(to,0,s);saveMusic()}
        renderSongs();
      }
      window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);
    });
  }
  function songRow(l,s,i,key,locked){
    var k=songKey(s),now=k===key;
    var li=el('li','srow'+(now?' now':''));li.tabIndex=0;li.setAttribute('role','button');li.dataset.i=i;
    li.setAttribute('aria-label',(now?'กำลังเล่น ':'เล่น ')+(s.title||'เพลงนี้'));
    li.title=l.virtual||locked?'คลิกเพื่อเล่น คลิกขวาเพื่อดูคำสั่ง':'คลิกเพื่อเล่น ลากเพื่อจัดคิว คลิกขวาเพื่อดูคำสั่ง';
    var th=el('span','sthumb');
    if(s.kind==='yt'){var im=new Image();im.alt='';im.draggable=false;im.onerror=function(){im.remove()};im.src='https://i.ytimg.com/vi/'+s.ytId+'/default.jpg';th.append(im)}
    var t=el('span','stitle'),tb=el('b');tb.append(hl(s.title||(s.kind==='yt'?'กำลังโหลดชื่อเพลง…':s.url)));t.append(tb);
    if(s.artist){var ta=el('i');ta.append(' · ',hl(s.artist));t.append(ta)}
    var fav=el('button','sbtn sfav'+(s.fav?' on':''));fav.type='button';fav.innerHTML=SVG_STAR;
    fav.setAttribute('aria-pressed',s.fav?'true':'false');fav.setAttribute('aria-label',(s.fav?'เอาออกจากเพลงที่ชอบ: ':'เก็บเป็นเพลงที่ชอบ: ')+(s.title||''));fav.title=s.fav?'เอาออกจากเพลงที่ชอบ':'เก็บเป็นเพลงที่ชอบ';
    fav.onclick=function(ev){
      ev.stopPropagation();var m=mid(fav),on=!s.fav;setFav(k,on);renderTabs();renderSongs();
      if(on)burst(m[0],m[1],['#ff3347','#fff','#e60022'],9,34);
    };
    var del=el('button','sbtn sdel');del.type='button';del.innerHTML=SVG_X;
    del.setAttribute('aria-label',(l.virtual?'เอาออกจากเพลงที่ชอบ: ':'ลบออกจากเพลย์ลิสต์: ')+(s.title||''));del.title=l.virtual?'เอาออกจากเพลงที่ชอบ':'ลบออกจากเพลย์ลิสต์';
    del.onclick=function(ev){ev.stopPropagation();exit([li],function(){removeSong(l,s)})};
    li.append(el('span','snum',now?'▶':String(i+1)),th,t);
    if(s.dur>1)li.append(el('span','sdur',fmt(s.dur)));
    li.append(fav,del);
    li.onclick=function(ev){if(noClick||(ev.target.closest&&ev.target.closest('.sbtn')))return;playSong(l.id,s.id)};
    li.oncontextmenu=function(ev){ev.preventDefault();songMenu(l,s,ev.clientX,ev.clientY)};
    li.onkeydown=function(ev){
      if(ev.target!==li)return;
      if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();ev.stopPropagation();playSong(l.id,s.id);return}
      if(ev.key==='ContextMenu'||(ev.shiftKey&&ev.key==='F10')){ev.preventDefault();var r=li.getBoundingClientRect();songMenu(l,s,r.left+40,r.bottom);return}
      if(ev.key!=='ArrowUp'&&ev.key!=='ArrowDown')return;
      ev.preventDefault();
      var rows=all($('songs'),'.srow'),at=rows.indexOf(li),d=ev.key==='ArrowDown'?1:-1;
      if(ev.altKey&&!l.virtual&&!locked){var j=i+d;if(j<0||j>=l.songs.length)return;l.songs.splice(i,1);l.songs.splice(j,0,s);saveMusic();renderSongs();var nx=$('songs').children[j];if(nx)nx.focus();return}
      if(rows[at+d])rows[at+d].focus();
    };
    if(!l.virtual&&!locked)bindDrag(li,l,i);
    return li;
  }
  function renderSongs(){
    var ul=$('songs'),hint=$('shint'),l=getList(viewId);
    if(!l){viewId=music.lists[0].id;l=getList(viewId)}
    if(!music.open){ul.replaceChildren();hint.hidden=true;syncLoop();return}
    var key=nowKey(),top=ul.scrollTop,list=l.songs,locked=false;
    if(query){locked=true;list=l.songs.filter(function(s){return ((s.title||'')+' '+(s.artist||'')).toLowerCase().indexOf(query)>=0})}
    hint.hidden=list.length>0;
    hint.textContent=locked&&l.songs.length?('ไม่พบเพลงที่ตรงกับ “'+rawQ+'” ในเพลย์ลิสต์นี้'):(l.virtual?'ยังไม่มีเพลงที่ชอบ กดดาวที่เพลงเพื่อเก็บไว้ที่นี่':'ยังไม่มีเพลง วางลิงก์เพลงหรือลิงก์เพลย์ลิสต์ของ YouTube ด้านบน แล้วกด Enter');
    ul.replaceChildren.apply(ul,list.map(function(s){return songRow(l,s,l.songs.indexOf(s),key,locked)}));snap(ul);
    ul.scrollTop=top;
    if(showNow){showNow=false;var nowRow=ul.querySelector('.srow.now');if(nowRow)nowRow.scrollIntoView({block:'nearest'})}
    syncLoop();
  }
  $('prevBtn').onclick=function(){step(-1)};
  $('nextBtn').onclick=function(){step(1)};
  $('shufBtn').onclick=function(){music.shuffle=!music.shuffle;hist=[];saveMusic();syncLoop();toast(music.shuffle?'เปิดสุ่มเพลง':'ปิดสุ่มเพลง')};
  $('repBtn').onclick=function(){music.repeat=repeatOne()?'all':'one';saveMusic();syncLoop();toast(repeatOne()?'วนเพลงเดียว':'วนทั้งคิว')};
  renderTabs();renderSongs();
  (function(){
    var n=music.now,s=n?findSong(getList(n.list),n.song):null;
    if(s){queue={list:n.list,song:n.song,key:songKey(s)};if(s.kind==='yt'){playYT(s.ytId,false,s);bootResume(s.ytId)}syncLoop();renderSongs();return}
    var last=prefs.last;
    if(last&&typeof last.url==='string'&&!music.lists.some(function(l){return l.songs.length})){var id=parseYT(last.url);if(id){playYT(id,false,last);bootResume(id)}}
  })();

  /* ---------- compact mode: only the music (CD deck, link bar, playlist) ---------- */
  var mini=false,rootEl=document.documentElement;
  function miniParts(){return [document.querySelector('.top'),$('search'),$('settings'),document.querySelector('.scroll'),$('foot')].filter(function(n){return n&&!n.hidden})}
  function setMini(on,quiet){
    on=!!on;if(on===mini)return;mini=on;if(!(ANDROID&&!OVERLAY))setPref('mini',on);
    $('miniBtn').setAttribute('aria-pressed',on?'true':'false');
    if(on){
      if(query||!$('search').hidden)closeSearch();
      $('gearBtn').setAttribute('aria-pressed','false');mascotHide();
      if(quiet||RM){rootEl.classList.add('mini');return}
      var runs=miniParts().map(function(n){return tween(n,[{opacity:1,transform:'none'},{opacity:0,transform:'translateY(-12px) scaleY(.85)'}],{duration:190,easing:'ease-in',fill:'forwards'})});
      setTimeout(function(){if(mini)rootEl.classList.add('mini');runs.forEach(function(a){if(a)a.cancel()})},200);
    }else{
      rootEl.classList.remove('mini');
      if(quiet)return;
      miniParts().forEach(function(n,i){tween(n,[{opacity:0,transform:'translateY(-16px) scale(.96)'},{opacity:1,transform:'none'}],{duration:420,delay:i*70,easing:BACK,fill:'backwards'})});
    }
  }
  $('miniBtn').onclick=function(){setMini(true)};
  $('maxBtn').onclick=function(){setMini(false)};
  if(prefs.mini&&!(ANDROID&&!OVERLAY))setMini(true,true);

  /* ---------- menus, messages, undo ---------- */
  var menuEl=null,toastT=0;
  function closeMenu(){if(!menuEl)return;menuEl.remove();menuEl=null;document.removeEventListener('pointerdown',menuOutside,true)}
  function menuOutside(ev){if(menuEl&&!menuEl.contains(ev.target))closeMenu()}
  function openMenu(x,y,entries){
    closeMenu();
    var m=el('div','menu');m.setAttribute('role','menu');
    entries.forEach(function(en){
      if(!en){m.append(el('i','msep'));return}
      if(en.head){m.append(el('span','mhead',en.head));return}
      var b=el('button','mitem'+(en.danger?' danger':''),en.label);b.type='button';b.setAttribute('role','menuitem');
      b.onclick=function(){closeMenu();en.run()};
      m.append(b);
    });
    document.body.append(m);
    var w=m.offsetWidth,h=m.offsetHeight;
    m.style.left=Math.max(6,Math.min(x,window.innerWidth-w-6))+'px';
    m.style.top=Math.max(6,Math.min(y,window.innerHeight-h-6))+'px';
    tween(m,[{opacity:0,transform:'translateY(-8px) scale(.92)'},{opacity:1,transform:'none'}],{duration:190,easing:BACK});
    menuEl=m;setTimeout(function(){document.addEventListener('pointerdown',menuOutside,true)},0);
    var first=m.querySelector('.mitem');if(first)first.focus({preventScroll:true});
  }
  document.addEventListener('keydown',function(ev){
    if(!menuEl)return;
    if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();closeMenu();return}
    if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){
      ev.preventDefault();ev.stopPropagation();
      var its=all(menuEl,'.mitem'),i=its.indexOf(document.activeElement);
      i=(i+(ev.key==='ArrowDown'?1:-1)+its.length)%its.length;its[i].focus({preventScroll:true});
    }
  },true);
  window.addEventListener('blur',closeMenu);
  function hideToast(){clearTimeout(toastT);$('toast').hidden=true}
  function toast(text,action,label,ms){
    var t=$('toast');t.replaceChildren(el('span',null,text));
    if(action){var b=el('button',null,label||'เลิกทำ');b.type='button';b.onclick=function(){hideToast();action()};t.append(b)}
    t.hidden=false;
    tween(t,[{opacity:0,transform:'translate(-50%,16px)'},{opacity:1,transform:'translate(-50%,0)'}],{duration:280,easing:BACK});
    clearTimeout(toastT);toastT=setTimeout(hideToast,ms||(action?7000:2400));
  }
  function snapItems(){var copy=JSON.stringify(items);return function(){items=JSON.parse(copy);persist();render(true)}}

  /* ---------- the cheering mascot ---------- */
  var masEl=$('mas'),handsEl=$('mhands'),bubEl=$('mbub'),masT=0,masHideT=0,masLast=-1;
  // Encouragement lines: hand-written ones, plus every opener paired with every follow-up (well over 1,000 in total).
  var CHEER_SOLO=['สู้ๆ นะ ทำได้อยู่แล้ว','ค่อยๆ ทำทีละอย่าง เดี๋ยวก็เสร็จ','มาไกลขนาดนี้แล้ว เก่งมาก','ยืดเส้นสักหน่อย แล้วลุยต่อ','โฟกัสอีกนิด ใกล้แล้ว!','ทำได้ดีมาก ไปต่อเลย','งานยากแค่ไหน เราก็ลุยได้','จิบน้ำหน่อยไหม แล้วไปต่อ','เชื่อมือตัวเองไว้','อีกนิดเดียว สู้!',
    'เก็บทีละงาน เดี๋ยวก็หมด','วันนี้ก็เต็มที่มากแล้วนะ','ผิดก็แก้ได้ ลองไปก่อนเลย','งานนี้ต้องออกมาดีแน่','แค่เริ่มก็ชนะไปครึ่งแล้ว','ไม่ต้องรีบ แค่อย่าหยุด','ติ๊กได้อีกข้อ ก็ใกล้เส้นชัยอีกก้าว','เหนื่อยก็พักแป๊บ แล้วมาลุยใหม่','คุณทำได้ดีกว่าที่คิดเยอะ','ทุกงานที่เสร็จคือชัยชนะเล็กๆ',
    'งานใหญ่ก็เริ่มจากข้อแรกนี่แหละ','วันนี้ขอแค่คืบหน้านิดเดียวก็พอ','ลองอีกรอบ เดี๋ยวก็ผ่าน','ไม่มีใครเก่งตั้งแต่วันแรกหรอก','ตั้งใจขนาดนี้ ผลลัพธ์ต้องดีแน่','เราอยู่ตรงนี้ เชียร์อยู่ตลอด','เอาทีละบรรทัด ทีละข้อ','ของดีต้องใช้เวลานิดนึง','ทำเสร็จก่อน แล้วค่อยทำให้สวย','ไม่ต้องเพอร์เฟกต์ ขอแค่ลงมือ',
    'วันนี้เก่งขึ้นกว่าเมื่อวานอีกนิด','ปัญหานี้มีทางออกแน่นอน','ติดตรงไหน ลองแตกเป็นข้อเล็กๆ ดู','หายใจลึกๆ แล้วไปต่อ','ไหวอยู่แล้ว เรื่องแค่นี้','สมาธิมาแล้ว ลุยเลย','งานเดินอยู่นะ เห็นไหม','อีกข้อเดียว แล้วค่อยพัก','ยิ่งทำยิ่งคล่อง เชื่อสิ','ความพยายามวันนี้ไม่หายไปไหน',
    'คนที่ไม่ยอมแพ้คือคนที่ไปถึง','ช้าหน่อยก็ได้ ขอให้ถึง','งานนี้มีแต่คุณที่ทำได้แบบนี้','แค่เปิดงานขึ้นมาก็เก่งแล้ว','ไม่ต้องเทียบกับใคร เทียบกับเมื่อวานพอ','เดี๋ยวมองย้อนกลับมาจะภูมิใจ','จุดที่ยากที่สุดกำลังจะผ่านไป','ทำไปยิ้มไป งานก็เสร็จ','วันนี้เป็นวันของคุณ','แรงยังมี ไปต่อได้อีก',
    'เก่งมากที่ยังนั่งทำอยู่ตรงนี้','งานค้างไม่น่ากลัว ถ้าเราเริ่มแล้ว','เริ่มจากข้อที่ง่ายสุดก่อนก็ได้','ข้อยากเอาไว้ตอนหัวแล่นๆ','ไอเดียคุณดีมาก ลองทำให้เห็นเลย','แก้ทีละจุด เดี๋ยวก็ครบ','ทุกครั้งที่ลอง คือเก่งขึ้นหนึ่งขั้น','ไม่มีความพยายามไหนสูญเปล่า','วันนี้ทำได้เท่านี้ก็ดีมากแล้ว','ลุยเลย เราเชื่อในตัวคุณ',
    'อย่าลืมชมตัวเองบ้างนะ','ขยับไหล่หน่อย เดี๋ยวเมื่อย','มองไกลๆ พักสายตาสักสิบวิ','น้ำสักแก้ว แล้วกลับมาลุย','นั่งหลังตรงหน่อย แล้วไปต่อ','เพลงดี งานก็เดิน','จังหวะกำลังมา อย่าเพิ่งหยุด','งานนี้กำลังเป็นรูปเป็นร่างแล้ว','เห็นไหม ติ๊กไปได้ตั้งหลายข้อแล้ว','ใกล้เสร็จกว่าที่คิดนะ',
    'บั๊กตัวนี้แพ้เราแน่นอน','โค้ดไม่รัน ก็แค่ยังไม่รันตอนนี้','เออเรอร์คือคำใบ้ ไม่ใช่กำแพง','เทสต์อีกรอบ เดี๋ยวก็เจอ','ระบบนี้ออกมาต้องเท่แน่','ผู้เล่นต้องชอบงานนี้แน่ๆ','เกมดีๆ ก็สร้างจากวันแบบนี้แหละ','เซฟงานแล้วลุยต่อเลย','ทีละระบบ เดี๋ยวก็ครบทั้งเกม','งานละเอียดแบบนี้ ต้องคนตั้งใจถึงทำได้',
    'เก่งมากที่ไม่ปล่อยผ่าน','ถามได้ ลองได้ พลาดได้','พลาดวันนี้ คือบทเรียนของพรุ่งนี้','ไม่เป็นไร เริ่มใหม่ได้เสมอ','ใจเย็นๆ เดี๋ยวก็คิดออก','บางทีทางออกก็อยู่ใกล้กว่าที่คิด','ลองมองอีกมุม เผื่อเจอทางลัด','งานนี้สอนอะไรเราเยอะเลย','เหนื่อยแปลว่ากำลังพยายาม','ความสม่ำเสมอชนะพรสวรรค์',
    'วันละนิดก็ถึงเป้าได้','ทำต่อไป อนาคตจะขอบคุณ','เป้าหมายอยู่ข้างหน้านี่เอง','ก้าวเล็กๆ ก็พาไปได้ไกล','งานนี้คุ้มค่ากับแรงที่ลงไป','คุณกำลังทำสิ่งที่เจ๋งมาก','ฝีมือขนาดนี้ สบายอยู่แล้ว','ลงมือแล้ว เดี๋ยวแรงใจตามมาเอง','ขอเสียงปรบมือให้ตัวเองหน่อย','ทำได้เท่าไหร่ ก็คือได้เท่านั้น ดีแล้ว',
    'เดินหน้าต่อ ไม่ต้องหันหลัง','วันนี้เราชนะความขี้เกียจแล้ว','แค่ไม่เลิก ก็มีแต่เก่งขึ้น','เรื่องยากๆ ก็เริ่มง่ายเมื่อเริ่มทำ','ข้อนี้เสร็จ จะโล่งขึ้นเยอะ','เคลียร์ข้อนี้ได้ ที่เหลือก็ไหล','พลังเต็มร้อย ลุย!','สู้ต่อไป เราอยู่ข้างๆ','เยี่ยมมาก ทำแบบนี้ต่อไปนะ','ไปกันต่อ งานรออยู่ แต่เราพร้อม',
    'คุณคือคนที่ทำงานนี้ได้ดีที่สุด','ทุกนาทีที่ตั้งใจ มีค่าเสมอ','งานดีไม่ได้มาจากความรีบ','ละเอียดอีกนิด งานจะปังขึ้นอีกเยอะ','เชื่อในกระบวนการ เดี๋ยวผลก็มา','เหลือไม่เยอะแล้ว ฮึบ!','ติ๊กถูกอีกอัน สะใจดีนะ','จดไว้แล้ว ทำทีละอัน ไม่มีหลุด','วางแผนดีแล้ว ที่เหลือแค่ลงมือ','วันนี้ทำเต็มที่ พรุ่งนี้ก็ง่ายขึ้น'];
  var CHEER_HEAD=['สู้ๆ นะ','เก่งมาก','เยี่ยมเลย','ไหวอยู่แล้ว','ใจเย็นๆ','ไม่ต้องรีบ','ดีมาก','สุดยอด','เอาล่ะ','ลุยเลย','ทำได้แน่','มาถูกทางแล้ว','อีกนิดเดียว','ยิ้มไว้','หายใจลึกๆ','เชื่อเถอะ','ไปต่อ','พร้อมนะ','โอเคเลย','เจ๋งมาก','นั่นแหละ','ค่อยๆ ไป','ไม่เป็นไร','เต็มที่เลย','ทีละนิด','สบายๆ','ฮึบ!','เฮ้','นี่แน่ะ','ว่าแล้วเชียว'];
  var CHEER_TAIL=['งานนี้ต้องออกมาดีแน่','ทำทีละอย่างเดี๋ยวก็เสร็จ','วันนี้คุณทำได้ดีแล้ว','ทุกข้อที่ติ๊กคือความคืบหน้า','ผิดก็แก้ได้เสมอ','เราเชียร์อยู่ตรงนี้','ความพยายามไม่เคยเสียเปล่า','บั๊กตัวนี้แพ้เราแน่','เก็บงานเล็กๆ ไปก่อนก็ได้','เริ่มจากข้อที่ง่ายที่สุดก็ได้',
    'พักสายตาแป๊บแล้วลุยต่อ','จิบน้ำแล้วไปกันต่อ','ยืดไหล่หน่อยแล้วค่อยไปต่อ','โฟกัสอีกสิบนาทีก็พอ','ติ๊กได้อีกข้อก็ชนะแล้ว','ของดีต้องใช้เวลา','ไม่ต้องเพอร์เฟกต์ก็เริ่มได้','ทำให้เสร็จก่อนแล้วค่อยเกลา','คนเก่งก็เริ่มจากศูนย์','วันนี้ดีกว่าเมื่อวานแล้ว',
    'งานนี้ต้องออกมาสนุกแน่','ทุกคนต้องชอบงานนี้','วันนี้มือขึ้นกว่าที่คิด','ไอเดียคุณดีอยู่แล้ว','งานยากแปลว่าเรากำลังโต','ทีละก้าวก็ถึงเหมือนกัน','ช้าแต่ไม่หยุดก็ถึง','แค่ลงมือก็ชนะครึ่งทางแล้ว','พลังยังเหลืออีกเยอะ','งานค้างไม่น่ากลัวหรอก',
    'ลองอีกทีเดี๋ยวก็ผ่าน','คุณเก่งกว่าที่ตัวเองคิด','เหนื่อยได้แต่อย่าเพิ่งท้อ','เรื่องนี้คุณเอาอยู่','ทุกครั้งที่ลองคือเก่งขึ้น','ความคืบหน้าเล็กๆ ก็นับ','ขอแค่ดีขึ้นวันละนิด','เดี๋ยวมองกลับมาจะภูมิใจ','ตั้งใจขนาดนี้ต้องได้ผล','เพลงดี งานก็เดิน'];
  var CHEER_TOTAL=CHEER_SOLO.length+CHEER_HEAD.length*CHEER_TAIL.length,cheerSeen=[];
  function cheerPick(){
    var n,tries=0;
    do{n=Math.floor(Math.random()*CHEER_TOTAL);tries++}while(cheerSeen.indexOf(n)>=0&&tries<20);
    cheerSeen.push(n);if(cheerSeen.length>200)cheerSeen.shift();
    if(n<CHEER_SOLO.length)return CHEER_SOLO[n];
    n-=CHEER_SOLO.length;
    return CHEER_HEAD[Math.floor(n/CHEER_TAIL.length)]+' '+CHEER_TAIL[n%CHEER_TAIL.length];
  }
  function mascotOn(){return prefs.mascot!==false}
  function cheerLine(){
    if(window.TWI&&TWI.en)return TWI.cheer();
    var ts=items.filter(isT),left=ts.filter(function(t){return !t.done}).length,pool=[];
    if(ts.length&&!left)pool.push('เคลียร์ครบทุกงานแล้ว สุดยอด!');
    if(left)pool.push('เหลืออีก '+left+' งาน ทีละอันนะ');
    if(left&&ts.length-left>0)pool.push('เสร็จไปแล้ว '+(ts.length-left)+' งาน เก่งมาก');
    if(wantPlay)pool.push('เพลงนี้ฟังเพลินดีนะ ลุยงานต่อ');
    if(pool.length&&Math.random()<.4)return pool[Math.floor(Math.random()*pool.length)];
    return cheerPick();
  }
  // computer: the mascot leans out at the widget's left side, in a small window of its own (the big screen keeps it on the top bar)
  var SIDE=!!(W&&W.mascotSide)&&!ANDROID,sideUp=false;
  rootEl.classList.toggle('mside',SIDE);
  function sideNow(){return SIDE&&!rootEl.classList.contains('xbig')}
  function mascotHide(){clearTimeout(masHideT);if(masEl)masEl.classList.remove('up');if(handsEl)handsEl.classList.remove('up');if(sideUp){sideUp=false;W.mascotSide(null)}}
  function mascotSay(text){
    if(!mascotOn()||document.hidden)return;
    if(sideNow()){
      if(rootEl.classList.contains('xlock')||rootEl.classList.contains('xtonly'))return;
      text=text||cheerLine();sideUp=true;
      W.mascotSide({text:window.TWI&&TWI.en&&TWI.t?TWI.t(text):text,img:mascotImg(),low:rootEl.classList.contains('lowram')});
      clearTimeout(masHideT);masHideT=setTimeout(function(){sideUp=false},5200);return;
    }
    var wall=mini?$('deck'):document.querySelector('.top');if(!wall)return;
    var top=Math.round(wall.getBoundingClientRect().top-$('shell').getBoundingClientRect().top);
    masEl.style.top=(top-(rootEl.classList.contains('mpic')?74:46))+'px';handsEl.style.top=(top-9)+'px';
    bubEl.textContent=text||cheerLine();
    masEl.classList.add('up');handsEl.classList.add('up');
    clearTimeout(masHideT);masHideT=setTimeout(mascotHide,5200);
  }
  function mascotTimer(){
    clearInterval(masT);rootEl.classList.toggle('mascot',mascotOn());
    if(!mascotOn()){mascotHide();return}
    var every=[20,60,300].indexOf(prefs.mascotEvery)>=0?prefs.mascotEvery:20;
    masT=setInterval(function(){mascotSay()},every*1000);
  }
  // the person's own picture (PNG, GIF, WebP, JPG) in place of the drawn mascot; the file itself lives in the program's data folder
  function mascotImg(){return typeof prefs.mascotImg==='string'&&prefs.mascotImg?prefs.mascotImg:null}
  function mascotSkin(){
    var body=masEl.querySelector('.mbody'),img=body.querySelector('img.mimg'),name=mascotImg();
    rootEl.classList.toggle('mpic',!!name);
    if(!name){if(img)img.remove();return}
    if(!img){img=new Image();img.className='mimg';img.alt='';img.draggable=false;img.onerror=function(){rootEl.classList.remove('mpic')};body.append(img)}
    img.src='/user/mascot?v='+encodeURIComponent(name);
  }
  function pickMascot(){
    if(!(W&&W.mascot)){toast('ปิดแล้วเปิดโปรแกรมใหม่หนึ่งรอบก่อน ถึงจะเปลี่ยนรูปมาสคอตได้',null,null,6000);return}
    var inp=el('input');inp.type='file';inp.accept='image/png,image/gif,image/webp,image/jpeg,image/apng';
    inp.onchange=function(){
      var f=inp.files&&inp.files[0];if(!f)return;
      if(f.size>8*1024*1024){toast('รูปใหญ่เกิน 8 MB ลองรูปที่เล็กกว่านี้');return}
      f.arrayBuffer().then(function(b){return W.mascot.set(new Uint8Array(b))}).then(function(r){
        if(!r||r.error){toast(r&&r.error==='size'?'รูปใหญ่เกิน 8 MB ลองรูปที่เล็กกว่านี้':'ใช้ไฟล์นี้ไม่ได้ เลือกรูป PNG GIF WebP หรือ JPG');return}
        prefs.mascotImg=r.name;if(prefs.mascot===false)setPref('mascot',true);
        mascotSkin();mascotTimer();renderSettings();mascotSay('หน้าใหม่มาแล้ว สู้ๆ นะ');
      },function(){toast('อ่านไฟล์รูปไม่ได้ ลองอีกครั้ง')});
    };
    inp.click();
  }
  // the person's own picture behind the big screen, drawn faint (the file is kept by the program, like the mascot's)
  function wallSkin(){var n=typeof prefs.bigBg==='string'&&prefs.bigBg?prefs.bigBg:null;rootEl.classList.toggle('xwall',!!n);rootEl.style.setProperty('--wall',n?'url("/user/pic/'+encodeURIComponent(n)+'")':'none')}
  function pickWall(){
    if(!(W&&W.pic)){toast('ปิดแล้วเปิดโปรแกรมใหม่หนึ่งรอบก่อน ถึงจะใส่รูปได้',null,null,6000);return}
    var inp=el('input');inp.type='file';inp.accept='image/png,image/gif,image/webp,image/jpeg';
    inp.onchange=function(){
      var f=inp.files&&inp.files[0];if(!f)return;
      if(f.size>8*1024*1024){toast('รูปใหญ่เกิน 8 MB ลองรูปที่เล็กกว่านี้');return}
      f.arrayBuffer().then(function(b){return W.pic.add('bg',new Uint8Array(b))}).then(function(r){
        if(!r||r.error){toast(r&&r.error==='size'?'รูปใหญ่เกิน 8 MB ลองรูปที่เล็กกว่านี้':'ใช้ไฟล์นี้ไม่ได้ เลือกรูป PNG GIF WebP หรือ JPG');return}
        prefs.bigBg=r.name;wallSkin();renderSettings();toast('ใส่พื้นหลังจอใหญ่แล้ว');
      },function(){toast('อ่านไฟล์รูปไม่ได้ ลองอีกครั้ง')});
    };
    inp.click();
  }
  function clearWall(){if(!prefs.bigBg)return;if(W&&W.pic)W.pic.drop(prefs.bigBg);delete prefs.bigBg;wallSkin();renderSettings()}
  wallSkin();
  function resetMascot(){if(!mascotImg())return;if(W&&W.mascot)W.mascot.clear();delete prefs.mascotImg;mascotSkin();renderSettings();mascotSay('กลับมาแล้ว!')}
  mascotSkin();applyLow();
  masEl.querySelector('.mbody').onclick=function(){mascotSay()};
  window.addEventListener('tw-cheer',function(){mascotSay()});
  mascotTimer();

  /* ---------- settings ---------- */
  var autoStart=false;
  function applyMaxH(){
    var z=prefs.zoom||1,area=(S.area||(window.screen&&screen.availHeight)||860);
    rootEl.style.setProperty('--maxh',Math.max(320,Math.floor(area/z)-(ANDROID?150:40))+'px');
  }
  function applyLow(){var on=prefs.lowRam===true;RM=RM0||on;rootEl.classList.toggle('lowram',on)}
  function applyRows(){rootEl.style.setProperty('--rows',[5,8,12].indexOf(prefs.songRows)>=0?prefs.songRows:5)}
  function syncMedia(){if(W&&W.media)W.media(prefs.mediaKeys!==false&&!!mode)}
  function chip(label,on,run){var b=el('button','chip'+(on?' on':''),label);b.type='button';b.setAttribute('aria-pressed',on?'true':'false');b.onclick=run;return b}
  function setRow(label,chips){var r=el('div','setrow');r.append(el('span','setlabel',label));var c=el('span','setchips');c.append.apply(c,chips);r.append(c);return r}
  function renderSettings(){
    var every=[20,60,300].indexOf(prefs.mascotEvery)>=0?prefs.mascotEvery:20,z=prefs.zoom||1,rowsN=[5,8,12].indexOf(prefs.songRows)>=0?prefs.songRows:5,mk=prefs.mediaKeys!==false;
    function pick(key,val,after){return function(){setPref(key,val);if(after)after();renderSettings()}}
    var rows=[
      setRow('มาสคอตให้กำลังใจ',[chip('เปิด',mascotOn(),pick('mascot',true,function(){mascotTimer();mascotSay('มาแล้ว! สู้ๆ นะ')})),chip('ปิด',!mascotOn(),pick('mascot',false,mascotTimer))]),
      setRow('โผล่มาทุก',[[20,'20 วิ'],[60,'1 นาที'],[300,'5 นาที']].map(function(o){return chip(o[1],every===o[0],pick('mascotEvery',o[0],mascotTimer))})),
      setRow('แถวเพลงที่แสดง',[5,8,12].map(function(n){return chip(String(n),rowsN===n,pick('songRows',n,applyRows))}))
    ];
    if(!ANDROID){
      rows.splice(2,0,setRow('รูปมาสคอต',[chip('ตัวเดิม',!mascotImg(),resetMascot),chip(mascotImg()?'เปลี่ยนรูป…':'ใส่รูปเอง (PNG / GIF)…',!!mascotImg(),pickMascot)]),
        setRow('พื้นหลังจอใหญ่',[chip('ไม่มี',!prefs.bigBg,clearWall),chip(prefs.bigBg?'เปลี่ยนรูป…':'ใส่รูป…',!!prefs.bigBg,pickWall)]));
      rows.push(
        setRow('ภาษา / Language',[chip('ไทย',prefs.lang!=='en',function(){setLang('th')}),chip('English',prefs.lang==='en',function(){setLang('en')})]),
        setRow('โหมด Low RAM',[chip('ปิด',prefs.lowRam!==true,pick('lowRam',false,applyLow)),chip('เปิด',prefs.lowRam===true,pick('lowRam',true,function(){applyLow();toast('Low RAM เปิดแล้ว: ไม่มีอนิเมชัน ไม่มีวิดีโอใน Locked In · ปิดแล้วเปิดโปรแกรมใหม่เพื่อให้เบาสุด',null,null,7000)}))]),
        setRow('ขนาดวิดเจ็ต',[[.85,'เล็ก'],[1,'ปกติ'],[1.15,'ใหญ่']].map(function(o){return chip(o[1],z===o[0],pick('zoom',o[0],function(){if(W&&W.zoom)W.zoom(o[0]);applyMaxH();if(typeof fit==='function'){lastH=0;setTimeout(fit,80)}}))})),
        setRow('ปุ่มมีเดียบนคีย์บอร์ด',[chip('ใช้คุมวิดเจ็ต',mk,pick('mediaKeys',true,syncMedia)),chip('ไม่ใช้',!mk,pick('mediaKeys',false,syncMedia))]),
        setRow('เปิดพร้อม Windows',[chip('เปิด',autoStart,function(){setAuto(true)}),chip('ปิด',!autoStart,function(){setAuto(false)})]),
        setRow('สำรองข้อมูล',[chip('สำรองตอนนี้',false,function(){
          if(!(W&&W.backup)){toast('สำรองได้เฉพาะในโปรแกรม TodoWidget');return}
          if(saveT){clearTimeout(saveT);flushItems()}
          setTimeout(function(){W.backup().then(function(p){toast(p?'สำรองแล้ว ไฟล์อยู่ในโฟลเดอร์ backups ข้างตัวโปรแกรม':'สำรองไม่สำเร็จ',null,null,5000)},function(){toast('สำรองไม่สำเร็จ')})},150);
        })]),
        setRow('Sync กับมือถือ (Wi-Fi เดียวกัน)',[chip('เปิด',!!syncInfo.on,function(){setSync(true)}),chip('ปิด',!syncInfo.on,function(){setSync(false)})])
      );
      if(syncInfo.on){
        var tell=el('p','setnote');
        tell.textContent='ในแอปมือถือ ใส่ที่อยู่ '+((syncInfo.ips&&syncInfo.ips.length)?syncInfo.ips.map(function(ip){return ip+':'+syncInfo.port}).join(' หรือ '):'(ไม่พบ Wi-Fi)')+' และรหัส '+syncInfo.code+' ถ้า Windows ถามเรื่องไฟร์วอลล์ให้กดอนุญาต';
        rows.push(tell);
      }
      if(W&&W.update)rows.push(setRow('เวอร์ชัน'+(appVer?' '+appVer:''),[chip('วิธีใช้',false,function(){if(window.TW&&TW.openGuide){closeSettings();TW.openGuide()}else{window.open('https://aforatomsgmail-blip.github.io/mywork/todowidget/guide/')}}),chip('เช็กอัปเดต',false,checkUpdate)]));
    }else{
      var addr=el('input','setin');addr.type='text';addr.inputMode='decimal';addr.placeholder='เช่น 192.168.1.5:47822';addr.value=prefs.syncAddr||'';addr.setAttribute('aria-label','ที่อยู่ของคอม');
      addr.onchange=function(){setPref('syncAddr',addr.value.trim())};
      var code=el('input','setin code');code.type='text';code.inputMode='numeric';code.maxLength=6;code.placeholder='รหัส 6 หลัก';code.value=prefs.syncCode||'';code.setAttribute('aria-label','รหัสจากโปรแกรมบนคอม');
      code.onchange=function(){setPref('syncCode',code.value.trim())};
      rows.push(
        setRow('Sync กับคอม: ที่อยู่',[addr]),
        setRow('รหัสจากคอม',[code,chip('Sync ตอนนี้',false,function(){setPref('syncAddr',addr.value.trim());setPref('syncCode',code.value.trim());syncNow(true)})]),
        setRow('วิดเจ็ตลอยทับแอปอื่น',[chip('เปิดวิดเจ็ตลอย',false,function(){if(W.float)W.float(true)})]),
        setRow('คีย์บอร์ด TodoWidget',[chip('เปิดใช้งานในระบบ',false,function(){if(W.keyboard)W.keyboard('enable')}),chip('สลับคีย์บอร์ด',false,function(){if(W.keyboard)W.keyboard('pick')})]),
        setRow('งานค้างบนหน้าจอล็อก',[chip('แสดง',prefs.lockTasks!==false,pick('lockTasks',true)),chip('ไม่แสดง',prefs.lockTasks===false,pick('lockTasks',false))]),
        setRow('สิทธิ์ของแอป',[chip('แจ้งเตือน',false,function(){if(W.ask)W.ask('notify')}),chip('แสดงทับแอปอื่น',false,function(){if(W.ask)W.ask('overlay')}),chip('ไม่จำกัดแบตเตอรี่',false,function(){if(W.ask)W.ask('battery')})])
      );
      if(syncNote){var sn=el('p','setnote',syncNote);rows.push(sn)}
    }
    var note=el('p','setnote','มาสคอตมีคำให้กำลังใจ '+CHEER_TOTAL.toLocaleString('en-US')+' แบบ · '+(ANDROID?'กดค้างที่เพลงหรือแท็บเพื่อดูคำสั่ง · ลากเลขหน้าเพลงเพื่อจัดคิว':'คีย์ลัด: Space เล่น/หยุด · Ctrl+F ค้นหา · คลิกขวาที่เพลงหรือแท็บเพื่อดูคำสั่ง'));
    $('settings').replaceChildren.apply($('settings'),rows.concat([note]));
  }
  // language: the page is drawn again from the start in the other language (the song stops and keeps its spot)
  function setLang(l){
    if((prefs.lang==='en'?'en':'th')===l)return;
    spotSave(true);setPref('lang',l);
    if(W&&W.yt&&mode==='yt')W.yt.cmd('stop');
    if(saveT){clearTimeout(saveT);flushItems()}
    setTimeout(function(){location.reload()},200);
  }
  // updates arrive by themselves; this says so, and offers the restart that switches to the new copy
  var appVer='';
  function updReady(v){toast('อัปเดต '+v+' พร้อมแล้ว',function(){spotSave(true);if(saveT){clearTimeout(saveT);flushItems()}W.update.restart()},'รีสตาร์ต',30000)}
  function checkUpdate(){
    toast('กำลังเช็กอัปเดต…',null,null,15000);
    W.update.check().then(function(u){if(u&&u.ready){updReady(u.ready)}else{toast(u?'เป็นเวอร์ชันล่าสุดแล้ว ('+u.version+')':'เช็กอัปเดตไม่ได้ ลองใหม่อีกครั้ง')}},function(){toast('เช็กอัปเดตไม่ได้ ลองใหม่อีกครั้ง')});
  }
  if(W&&W.update&&!ANDROID){
    W.update.onReady(function(u){if(u&&u.version)updReady(u.version)});
    W.update.state().then(function(u){if(!u)return;appVer=u.version||'';if(u.ready)updReady(u.ready)},function(){});
  }
  var syncInfo={on:false,ips:[],port:47822,code:''};
  function setSync(on){
    if(!(W&&W.sync&&W.sync.set)){toast('ตั้งค่านี้ได้เฉพาะในโปรแกรม TodoWidget');return}
    W.sync.set(!!on).then(function(i){if(i)syncInfo=i;renderSettings()},function(){toast('เปิด Sync ไม่สำเร็จ')});
  }
  if(W&&W.sync&&W.sync.info)W.sync.info().then(function(i){if(i)syncInfo=i;if(!$('settings').hidden)renderSettings()},function(){});
  function setAuto(on){
    if(!(W&&W.autostart)){toast('ตั้งค่านี้ได้เฉพาะในโปรแกรม TodoWidget');return}
    W.autostart(on).then(function(v){autoStart=!!v;renderSettings();if(on&&!autoStart)toast('ตั้งให้เปิดพร้อม Windows ไม่สำเร็จ')},function(){toast('ตั้งค่าไม่สำเร็จ')});
  }
  function closeSettings(){
    var s=$('settings');$('gearBtn').setAttribute('aria-pressed','false');
    if(s.hidden)return;
    var a=tween(s,[{opacity:1,transform:'none'},{opacity:0,transform:'translateY(-10px) scaleY(.5)'}],{duration:170,easing:'ease-in'});
    if(a){a.onfinish=function(){s.hidden=true}}else{s.hidden=true}
  }
  $('gearBtn').onclick=function(){
    var s=$('settings');
    if(!s.hidden){closeSettings();return}
    document.dispatchEvent(new Event('tw-panel'));
    renderSettings();s.hidden=false;this.setAttribute('aria-pressed','true');
    tween(s,[{opacity:0,transform:'translateY(-14px) scaleY(.4)'},{opacity:1,transform:'none'}],{duration:360,easing:BACK});
  };
  if(W&&W.autostart)W.autostart().then(function(v){autoStart=!!v;if(!$('settings').hidden)renderSettings()},function(){});
  applyRows();applyMaxH();
  if(prefs.zoom&&prefs.zoom!==1&&W&&W.zoom)W.zoom(prefs.zoom);

  /* ---------- keyboard and media keys ---------- */
  if(W&&W.onMedia)W.onMedia(function(k){
    if(k==='toggle'){if(wantPlay){stop()}else{start()}}
    else if(k==='next'){step(1)}
    else if(k==='prev'){step(-1)}
    else if(k==='stop'){if(wantPlay)stop()}
    else if(k==='play'){if(!wantPlay)start()}
    else if(k==='pause'){if(wantPlay)stop()}
    else if(typeof k==='string'&&k.indexOf('seek:')===0){var st=parseFloat(k.slice(5));if(st>=0&&mode){bSeek(st);showSeek();sub();np()}}
  });
  document.addEventListener('keydown',function(ev){
    if(ev.key!==' '||ev.ctrlKey||ev.metaKey||ev.altKey||!mode||menuEl)return;
    var t=ev.target,tag=t&&t.tagName;
    if(tag==='INPUT'||tag==='BUTTON'||tag==='TEXTAREA'||(t&&t.getAttribute&&t.getAttribute('role')==='button'))return;
    ev.preventDefault();if(wantPlay){stop()}else{start()}
  });

  /* ---------- sync between the computer and the phone (same Wi-Fi) ---------- */
  function syncState(){
    if(saveT){clearTimeout(saveT);flushItems()}else{stamp()}
    return {items:JSON.parse(JSON.stringify(items)),tomb:tomb,lists:JSON.parse(JSON.stringify(music.lists)),musicAt:prefs.musicAt||0};
  }
  function syncMerge(r){
    if(!r||!Array.isArray(r.items))return syncState();
    stamp();
    var byId={},rt=r.tomb&&typeof r.tomb==='object'?r.tomb:{},changed=false,tombChanged=false;
    items.forEach(function(x){byId[x.id]=x});
    r.items.forEach(function(x){
      if(!x||typeof x.id!=='string'||!(isP(x)||isT(x)||isW(x)))return;
      var mine=byId[x.id],ru=x.u||0;
      if(!mine){if((tomb[x.id]||0)>=ru)return;items.push(x);byId[x.id]=x;changed=true}
      else if(ru>(mine.u||0)){items[items.indexOf(mine)]=x;byId[x.id]=x;changed=true}
    });
    Object.keys(rt).forEach(function(id){
      var at=Number(rt[id])||0,mine=byId[id];
      if(mine){if(at>(mine.u||0)){items.splice(items.indexOf(mine),1);delete byId[id];changed=true}else{return}}
      if(!(tomb[id]>=at)){tomb[id]=at;tombChanged=true}
    });
    if(Array.isArray(r.lists)&&(r.musicAt||0)>(prefs.musicAt||0)){
      music.lists=r.lists.filter(function(l){return l&&typeof l.id==='string'&&Array.isArray(l.songs)});
      if(!music.lists.length)music.lists.push({id:uid('l'),name:'Playlist 1',songs:[]});
      if(!(viewId===FAV||realList(viewId)))viewId=music.lists[0].id;
      listsJson=JSON.stringify(music.lists);setPref('musicAt',r.musicAt);
      clearTimeout(musicT);musicT=0;setPref('music',JSON.parse(JSON.stringify(music)));
      renderTabs();renderSongs();
    }
    if(tombChanged)setPref('tomb',tomb);
    if(changed){remember();clearTimeout(saveT);saveT=0;var copy=JSON.parse(JSON.stringify(items));if(W){W.saveItems(copy)}else{lset('todowidget.items',JSON.stringify(copy))}render()}
    return {items:JSON.parse(JSON.stringify(items)),tomb:tomb,lists:JSON.parse(JSON.stringify(music.lists)),musicAt:prefs.musicAt||0};
  }
  // computer: answer the phone
  if(W&&W.sync&&W.sync.onIn)W.sync.onIn(function(id,payload){var out=null;try{out=syncMerge(payload)}catch(e){}W.sync.out(id,out)});
  // phone: talk to the computer
  var syncT=0,syncBusy=false,syncNote='';
  function syncTarget(){var a=String(prefs.syncAddr||'').trim().replace(/^https?:\/\//i,'').replace(/\/+$/,''),c=String(prefs.syncCode||'').trim();if(!a||!/^\d{6}$/.test(c))return null;if(!/:\d+$/.test(a))a+=':47822';return 'http://'+a+'/sync?code='+c}
  function syncNow(loud){
    var url=syncTarget();
    if(!(W&&W.http)||!url){if(loud)toast('ใส่ที่อยู่ของคอมและรหัส 6 หลักในตั้งค่าก่อน');return}
    if(syncBusy)return;syncBusy=true;
    W.http('POST',url,syncState()).then(function(res){
      syncBusy=false;
      if(!res||res.error||!res.body){syncNote=res&&res.status===403?'รหัสไม่ถูกต้อง':'ต่อกับคอมไม่ได้';if(loud)toast(syncNote+' เช็กว่าอยู่ Wi-Fi เดียวกันและเปิด Sync บนคอมแล้ว');if(!$('settings').hidden)renderSettings();return}
      var data=null;try{data=typeof res.body==='string'?JSON.parse(res.body):res.body}catch(e){}
      if(!data||!Array.isArray(data.items)){syncNote='คอมตอบกลับผิดรูปแบบ';if(loud)toast(syncNote);return}
      syncMerge(data);
      var d=new Date();syncNote='Sync ล่าสุด '+('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2);
      if(loud)toast('Sync กับคอมแล้ว');
      if(W.logs){try{var lg=W.logs();if(lg)W.http('POST',url.replace('/sync?','/log?'),{text:lg})}catch(e){}}
      if(!$('settings').hidden)renderSettings();
    },function(){syncBusy=false;syncNote='ต่อกับคอมไม่ได้';if(loud)toast(syncNote)});
  }
  if(ANDROID){
    setInterval(function(){if(!document.hidden)syncNow(false)},20000);
    setTimeout(function(){syncNow(false)},1500);
  }

  /* ---------- window ---------- */
  var shellEl=$('shell'),pin=prefs.pin!==false;
  $('pinBtn').setAttribute('aria-pressed',pin?'true':'false');
  if(W&&!ANDROID){
    $('pinBtn').onclick=function(){pin=!pin;this.setAttribute('aria-pressed',pin?'true':'false');W.pin(pin)};
    $('minBtn').onclick=function(){W.minimize()};
    $('closeBtn').onclick=function(){spotSave(true);if(saveT){clearTimeout(saveT);flushItems()}W.close()};
  }else{
    $('pinBtn').hidden=$('minBtn').hidden=true;$('closeBtn').hidden=!OVERLAY;
    if(ANDROID)$('closeBtn').onclick=function(){if(saveT){clearTimeout(saveT);flushItems()}W.close()};
  }
  var lastH=0,fitT=0;
  var fit=function(){if(!W||(ANDROID&&!OVERLAY)||rootEl.classList.contains('xbig'))return;var h=Math.ceil(shellEl.getBoundingClientRect().height)+2;if(Math.abs(h-lastH)<2)return;var up=h>lastH;lastH=h;if(up&&W.grow&&!ANDROID){W.grow(h)}else{W.size(h)}};
  if(W){
    // taller: at once, so nothing is cut off while it appears; shorter: a moment later, once things have settled
    if(window.ResizeObserver){new ResizeObserver(function(){clearTimeout(fitT);if(Math.ceil(shellEl.getBoundingClientRect().height)+2>lastH+1){fit()}else{fitT=setTimeout(fit,40)}}).observe(shellEl)}
    fit();
  }
  if(ANDROID){
    // one page serves both the app and the floating widget; the app tells it where it is showing
    var miniTitle=$('miniBtn').title,miniLabel=$('miniBtn').getAttribute('aria-label')||miniTitle;
    $('miniBtn').onclick=function(){if(OVERLAY){setMini(true)}else if(W.float){W.float(true)}};
    var setHost=function(ov){
      OVERLAY=!!ov;
      rootEl.classList.toggle('widget',OVERLAY);rootEl.classList.toggle('solid',!OVERLAY);rootEl.classList.toggle('page',!OVERLAY);
      $('closeBtn').hidden=!OVERLAY;
      $('miniBtn').title=OVERLAY?miniTitle:'วิดเจ็ตลอยทับแอปอื่น';$('miniBtn').setAttribute('aria-label',OVERLAY?miniLabel:'วิดเจ็ตลอยทับแอปอื่น');
      if(OVERLAY){
        if(!prefs.overlaySeen){setPref('overlaySeen',true);setPref('mini',true)}
        if(prefs.mini)setMini(true,true);
        lastH=0;setTimeout(fit,60);
      }else if(mini){setMini(false,true)}
      applyMaxH();window.scrollTo(0,0);
    };
    window.__host=setHost;setHost(OVERLAY);
  }

  /* ---------- handles for the add-on scripts ---------- */
  window.TW={$:$,el:el,W:W,prefs:prefs,ANDROID:ANDROID,OVERLAY:OVERLAY,BACK:BACK,tween:tween,toast:toast,hideToast:hideToast,setPref:setPref,mascotSay:mascotSay,chip:chip,setRow:setRow,
    closeSettings:closeSettings,snap:snap,isP:isP,isW:isW,refit:function(){lastH=0;fit()},items:function(){return items},isT:isT,save:save,render:render,uid:uid,
    music:{lists:function(){return music.lists.map(function(l){return {id:l.id,name:l.name}})},menu:openMenu,
      play:function(v){queue={list:null,song:null,key:'yt:'+v.id};playYT(v.id,true,{title:v.title,artist:v.author});syncLoop();renderSongs()},
      add:function(v,listId){
        var ref=addSong({kind:'yt',ytId:v.id,url:ytUrl(v.id),title:v.title||'',artist:v.author||'',dur:Math.round(v.dur||0)},realList(listId)||realList(viewId)||music.lists[0]);
        if(queue&&!queue.song&&queue.key==='yt:'+v.id){queue.list=ref.list.id;queue.song=ref.song.id;music.now={list:queue.list,song:queue.song};saveMusic()}
        renderTabs();renderSongs();return {isNew:ref.isNew,name:ref.list.name};
      }}};
  document.addEventListener('tw-toggle',function(e){
    var t=null;items.forEach(function(x){if(x.id===e.detail&&isT(x))t=x});
    if(t){t.done=!t.done;t.doneAt=t.done?Date.now():null;save(t);render(true)}
  });
  document.dispatchEvent(new Event('tw-ready'));
})();
