/* Case SOP — one reviewed archive per release. GitHub handles sign-in and commits. */
(function(root){
  'use strict';
  const kit=root.SopPackage;
  if(!kit)return;
  const {readable,limits}=kit;
  const tabId=m=>m.filename.slice(-24,-4);
  function releasesOf(rows){
    const seen=new Set();
    return rows.filter(r=>{if(seen.has(r.name))return false;seen.add(r.name);return true;});
  }
  const day=m=>new Date(Date.parse(m.created)+8*3600000).toISOString().slice(0,10);
  let parsers;
  function loadParsers(){
    if(!parsers)parsers=Promise.all(['fflate','js-yaml'].map(name=>new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='assets/skills/'+name+'.min.js';script.onload=resolve;
      script.onerror=()=>{script.remove();reject(Error('文件解析组件加载失败，请检查网络后重试。'));};
      document.head.append(script);
    }))).catch(err=>{parsers=null;throw err;});
    return parsers;
  }
  root.SopSkills=function({content,modal,el,span,box,btn,ident,label,link,icon,img,cover,caseName,byId,stepsOf,openCase,nav,showDialog,announce,sourceURL,repoURL,state,clearFilters,normalize}){
    const eligible=[...byId.values()].filter(c=>stepsOf(c).length).reverse();
    const workflow=id=>byId.get(id);
    const step=(c,id)=>c&&id?stepsOf(c).find(x=>x.id===id):null;
    const base=new URL('skills/',location.protocol==='file:'?sourceURL:location.href);
    const publishURL=repoURL+'/upload/main/skills';
    const fileURL=filename=>new URL(encodeURIComponent(filename),base).href;
    const message=(s,cls='')=>{const p=el('p','sk-msg '+cls,s);p.setAttribute('role','status');return p;};
    const allSources=m=>m.sources.map(s=>workflow(s.id)).filter(Boolean);
    const matches=(txt,term)=>normalize(term).split(' ').filter(Boolean).every(t=>normalize(txt).includes(t));
    const uploader=(c=null,s=null)=>launch(c,s);
    const uploadButton=(c=null,cls='primary',id='uploadSkill')=>ident(btn(cls,'上传 Skill',()=>uploader(c),'upload'),id);
    const go=r=>nav({view:'skills',skill:r?tabId(r):'',q:'',kind:'全部',focus:'',onlyNew:false,model:''});
    const recordFor=c=>catalogue.filter(m=>m.sources.some(s=>s.id===c.id));
    const where=(s,full=false)=>{
      const c=workflow(s.id), item=step(c,s.step);
      if(!c)return '来源暂未收录';
      return (full?c.title:caseName(c))+(item?` · 第 ${item.seq} 步 ${item.name}`:s.step?' · 原步骤已调整':'');
    };
    function save(filename,content,type='application/zip'){
      const u=URL.createObjectURL(new Blob([content],{type}));
      const a=el('a');a.href=u;a.download=filename;(modal.open?modal:document.body).append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(u),30000);
    }
    async function copy(text,out){
      try{await navigator.clipboard.writeText(text);out.textContent='已复制。';}
      catch{const t=el('textarea','sk-clipboard');t.value=text;out.replaceChildren(t);t.select();out.append('请手动复制选中的内容。');}
    }
    let catalogue=[], fetchJob=null, fetched=false, problem='', missing=0;
    async function request(url,range=false){
      const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),20000);
      try{
        const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:ctrl.signal,
          headers:range?{Range:'bytes=-'+limits.tail}:{},cache:range?'default':'no-store'});
        if(!res.ok)throw Error('获取资源失败');
        const len=Number(res.headers.get('Content-Length'));
        if(len>limits.archive)throw Error('文件超出限制');
        const out=new Uint8Array(await res.arrayBuffer());
        if(out.length>limits.archive)throw Error('文件超出限制');
        return range?out.subarray(-limits.tail):out;
      }finally{clearTimeout(timer);}
    }
    async function fetchIndex(bust){
      const url=new URL('catalog.json',base);
      if(bust)url.searchParams.set('check',String(Date.now()));
      const data=JSON.parse(new TextDecoder().decode(await request(url.href)));
      if(data?.schema!=='case-sop/skills-1'||!Array.isArray(data.files))throw Error('目录格式不正确');
      const files=[...new Set(data.files)];
      const old=new Map(catalogue.map(r=>[r.filename,r]));
      const rows=[];
      // Fetch at most four small ZIP comments at once, never the entire library of ZIPs.
      let cursor=0;
      const worker=async()=>{
        while(cursor<files.length){
          const filename=files[cursor++];
          if(!kit.fileOK(filename))continue;
          try{rows.push(old.get(filename)||kit.readSummary(await request(fileURL(filename),true),filename));}
          catch{/* A bad or not-yet-deployed release should not hide the rest. */}
        }
      };
      await Promise.all(Array.from({length:Math.min(4,files.length)},worker));
      missing=files.length-rows.length;
      catalogue=rows.sort((a,b)=>b.created.localeCompare(a.created)||a.filename.localeCompare(b.filename));
      fetched=true;problem='';
    }
    function load(force=false){
      if(fetchJob)return fetchJob;
      if(fetched&&!force)return Promise.resolve();
      fetchJob=fetchIndex(force).catch(()=>{problem='公开目录读取失败。请检查网络，稍后刷新。';}).finally(()=>{fetchJob=null;});
      return fetchJob;
    }
    async function readPackage(m){
      await loadParsers();
      let bytes;
      try{bytes=await request(fileURL(m.filename));}catch{throw Error('暂时无法下载这个版本，请稍后重试。');}
      return kit.verifyPackage(bytes,m.filename);
    }
    function sourceLinks(m){
      const group=box('sk-sources');
      for(const s of m.sources){
        const c=workflow(s.id);
        if(!c){group.append(span('subline',where(s)));continue;}
        const dest=btn('sk-source-link','',()=>openCase(c,step(c,s.step)?.seq));
        dest.append(img(cover(c),'',''),span('',span('sk-origin',`${c.kind} · ${c.model}`),span('sk-source-title',where(s,true))),icon('right'));
        group.append(dest);
      }
      return group;
    }
    function fileViewer(data){
      const content=box('sk-files'), bar=box('sk-filebar'), files=label(el('select','sk-input'),'选择预览文件');
      const text=el('pre','sk-code');text.tabIndex=0;
      const status=message('');
      const copyButton=btn('text-button small','复制内容',()=>copy(text.textContent,status),'copy');
      for(const [i,f] of data.files.entries())files.append(new Option(`${f.path}  ·  ${readable(f.data.length)}`,i));
      function update(){
        const f=data.files[files.selectedIndex];
        copyButton.disabled=f.preview==null||f.truncated;
        text.textContent=f.preview==null?'二进制文件，不在网页中执行或展示。请在本机核对。':f.preview||'（空文件）';
        status.textContent=f.truncated?'仅预览前 256K 字符，请另行核对完整文件。':'';text.scrollTop=0;
      }
      files.onchange=update;update();
      bar.append(files,copyButton);
      content.append(bar,text,status);
      return content;
    }
    function card(m,compact=false){
      const c=allSources(m)[0];
      const body=box('sk-item-main',box('sk-item-name',el('h3','',m.title),span('sk-version','v'+m.version)),el('p','sk-summary',m.description));
      const info=[m.name!==m.title?m.name:'',`${m.count} 个文件`,readable(m.bytes),day(m)].filter(Boolean).join('  ·  ');
      body.append(span('subline',info));
      const open=ident(btn('sk-preview','',()=>go(m)),'skill-'+tabId(m));
      if(c&&!compact)open.append(img(cover(c),'sk-thumb',''));
      open.append(body,icon('right'));label(open,`查看 Skill：${m.title} v${m.version}`);
      const node=el('article','sk-item'+(compact?' compact':''),open);
      if(!compact){
        const related=box('sk-related',span('subline','来源 SOP'));
        for(const s of m.sources){const c=workflow(s.id);if(c)related.append(btn('inline-tool',where(s),()=>openCase(c,step(c,s.step)?.seq)));}
        node.append(related);
      }
      return node;
    }
    function detail(panel,m){
      const back=ident(btn('text-button','返回 Skill 库',()=>go(null),'back'),'skillBack');
      const notice=message(''), copyLink=btn('secondary small','复制链接',()=>copy(sourceURL+'#view=skills&skill='+tabId(m),notice),'link');
      const get=btn('primary small','下载 ZIP',()=>{if(pack)save(m.filename,pack.bytes);},'download');
      get.disabled=true;
      const toolbar=box('sk-toolbar',back,box('sk-actions',copyLink,get));
      const head=box('sk-detail-head',ident(el('h1','page-title',m.title),'pageTitle'),span('sk-version','v'+m.version));
      const versions=catalogue.filter(r=>r.name===m.name);
      if(versions.length>1){
        const version=label(el('select','sk-input sk-versions'),'切换版本');
        for(const v of versions)version.append(new Option(`v${v.version} · ${day(v)}`,tabId(v)));
        version.value=tabId(m);version.onchange=()=>go(versions.find(r=>tabId(r)===version.value));head.append(version);
      }
      const reader=box('sk-reading',message('正在校验文件…'));
      const side=box('sk-detail-side',el('h2','','来源 SOP'),sourceLinks(m),el('p','subline','由上传者根据案例整理，不代表原作者的发布或背书。请核查内容后再使用。'));
      panel.append(toolbar,notice,head,el('p','sk-purpose',m.description),el('p','subline',`${m.name} · ${m.count} 个文件 · 解压后 ${readable(m.bytes)} · ${day(m)}`),box('sk-detail-grid',reader,side));
      let pack;
      async function fetchIt(){
        reader.replaceChildren(message('正在校验文件…'));
        try{
          pack=await readPackage(m);
          if(!reader.isConnected)return;
          get.disabled=false;
          reader.replaceChildren(fileViewer(pack.data),el('p','sk-digest',`SHA-256  ${pack.sha}`));
        }catch(e){reader.replaceChildren(message(e.message,'negative'),btn('secondary small','重新读取',fetchIt));}
      }
      fetchIt();
    }
    function filtered(){
      const {q,kind}=state();
      return catalogue.filter(m=>{
        const cases=allSources(m);
        return (kind==='全部'||cases.some(c=>c.kind===kind))&&matches([m.title,m.description,m.name,m.version,...cases.flatMap(c=>[c.title,c.model,c.kind,c.tools]),...m.sources.map(s=>where(s))].join(' '),q);
      });
    }
    function pickFiles(onFiles,compact=false){
      const createInput=folder=>{
        const input=el('input');input.type='file';input.hidden=true;
        if(folder){input.setAttribute('webkitdirectory','');input.multiple=true;}
        else input.accept='.md,.zip,.skill';
        input.id=folder?'skillFolder':'skillFile';
        input.onchange=()=>{const chosen=Array.from(input.files||[]);input.value='';if(chosen.length)onFiles(chosen);};
        return input;
      };
      const single=createInput(false),folder=createInput(true),actions=box('sk-actions');
      actions.append(ident(btn('secondary small','选择文件',()=>single.click(),'upload'),'chooseSkillFile'));
      if('webkitdirectory' in folder)actions.append(ident(btn('text-button small','选择文件夹',()=>folder.click(),'folder'),'chooseSkillFolder'));
      const drop=box('sk-drop'+(compact?' sk-drop-compact':''),single,folder,el('h3','','拖入 SKILL.md、ZIP 或 .skill'),actions);
      drop.append(el('p','subline','一个包只放一个 Skill，带脚本或参考资料请选完整文件夹或压缩包。'));
      asDropzone(drop,onFiles);return drop;
    }
    function asDropzone(zone,receive){
      zone.ondragover=e=>{e.preventDefault();zone.classList.add('over');};
      zone.ondragleave=e=>{if(!zone.contains(e.relatedTarget))zone.classList.remove('over');};
      zone.ondrop=e=>{
        e.preventDefault();zone.classList.remove('over');
        if([...e.dataTransfer.items].some(i=>i.webkitGetAsEntry?.()?.isDirectory)){receive([],true);return;}
        receive(Array.from(e.dataTransfer.files));
      };
    }
    function suggestions(filter=''){
      const pool=filter?eligible.filter(c=>matches([c.title,c.author,c.kind,c.tools,c.model].join(' '),filter)):
        [...new Set([workflow('v2-storm'),workflow('v2-nighttrain'),workflow('v2-rain'),workflow('v2-image2mecha'),...eligible])].filter(c=>c && stepsOf(c).length).slice(0,4);
      const grid=box('sk-picks');
      for(const c of pool){
        const photo=btn('sk-pick-photo','',()=>launch(c));
        label(photo,'从 '+c.title+' 上传 Skill');
        photo.append(img(cover(c),'',''),span('sk-pick-plus',icon('plus')));
        const name=btn('sk-pick-title',caseName(c),()=>openCase(c));name.title='查看 SOP：'+c.title;
        grid.append(el('article','sk-pick',photo,box('sk-pick-body',name,span('subline',`${c.kind} · ${stepsOf(c).length} 步`))));
      }
      if(!pool.length)return box('no-result',el('h2','','没有匹配的来源 SOP'),btn('secondary small','清空搜索',clearFilters));
      return box('sk-start',box('sk-headline',el('h2','',filter?'匹配的来源 SOP':'从案例上传'),btn('text-button',`选择来源 SOP（${eligible.length}）`,()=>launch(null,null,[],false,true),'steps')),grid);
    }
    function library(panel){
      const {q,kind,skill}=state();
      if(skill){
        const item=catalogue.find(m=>tabId(m)===skill);
        if(item){detail(panel,item);return;}
        panel.append(box('no-result',el('h2','','没有读到这个版本'),el('p','',problem||'可能仍在构建，或该版本已移除。'),btn('secondary','返回 Skill 库',()=>go(null)),btn('text-button','重新检查',refresh,'refresh')));
        return;
      }
      const items=releasesOf(filtered());
      const title=ident(el('h1','page-title','Skill 库',catalogue.length?span('amount',items.length):null),'pageTitle');
      const header=box('sk-toolbar',box('sk-headline',title,el('p','subline',catalogue.length?`已发布 ${catalogue.length} 个版本 · 可回看来源案例和具体步骤`:'收录从案例制作流程中提炼的 Skill。')),
        box('sk-actions',ident(btn('text-button small','刷新',refresh,'refresh'),'refreshSkills'),catalogue.length?uploadButton():null));
      panel.append(header);
      if(problem)panel.append(message(problem+(fetched?' 当前显示上次读取的内容。':''),'negative'));
      if(missing)panel.append(message(`${missing} 个包暂时无法读取，请刷新，或检查 ZIP 是否为本站生成的原文件。`,'negative'));
      if(!catalogue.length){
        const intro=box('sk-landing');
        intro.setAttribute('aria-label','上传与公开说明');
        const drop=box('sk-inbox',icon('upload'),
          el('h2','',!problem&&!missing?'还没有公开的 Skill':'上传前先检查 Skill'),
          el('p','subline','把 SKILL.md、ZIP 或 .skill 拖到这里，也可以选择完整文件夹。'),uploadButton());
        asDropzone(drop,(files,dir)=>launch(null,null,files,dir));
        const guide=box('sk-guide',el('h2','','怎样发布 Skill'),
          el('p','',el('strong','','本机预览'),'先读名称、用途和文件清单，不会上传或执行脚本。'),
          el('p','',el('strong','','关联 SOP'),'选择来源案例，可以精确到某一步。'),
          el('p','',el('strong','','确认公开'),'下载发布包，在 GitHub 提交这个 ZIP。构建完成后访客即可下载。'));
        intro.append(drop,guide);
        if(!q)panel.append(intro);else panel.append(box('sk-toolbar',message('当前还没有公开的 Skill，以下是可关联的案例。'),uploadButton()));
        panel.append(suggestions(q));
      }else{
        const filters=box('kinds');
        for(const k of ['全部','建模','动画','游戏']){
          const b=btn('kind',k,()=>nav({view:'skills',kind:k,skill:''}));b.setAttribute('aria-pressed',String(k===kind));filters.append(b);
        }
        panel.append(box('filterbar',filters,q||kind!=='全部'?btn('clear-action','清空筛选',clearFilters,'cross'):null));
        if(!items.length)panel.append(box('no-result',icon('search'),el('h2','','没有匹配的 Skill'),btn('secondary','查看全部',clearFilters)));
        else panel.append(box('sk-list',...items.map(m=>card(m))));
      }
      announce(`${items.length} 项 Skill`);
    }
    function render(){
      const panel=box('wrap catalogue sk-root');content.replaceChildren(panel);
      if(fetched||problem)library(panel);
      else{
        panel.append(message('正在读取 Skill 库…'));
        load().then(()=>{if(panel.isConnected){panel.replaceChildren();library(panel);}});
      }
    }
    async function refresh(){
      const b=document.getElementById('refreshSkills');if(b){b.disabled=true;b.textContent='刷新中…';}
      await load(true);
      if(state().view==='skills')render();
    }
    function caseBlock(c){
      const out=box('sk-case',message('正在读取关联 Skill…'));
      function paint(){
        const list=releasesOf(recordFor(c));
        out.replaceChildren(box('sk-toolbar',el('p','subline',list.length?`已关联 ${list.length} 项 Skill`:(problem||missing?'部分关联信息暂不可用。':'这个 SOP 还没有关联的 Skill。')),
          box('sk-actions',btn('text-button small','查看 Skill 库',()=>go(null)),uploadButton(c,'secondary small','addCaseSkill'))));
        for(const m of list)out.append(card(m,true));
      }
      if(fetched)paint();else load().then(()=>{if(out.isConnected)paint();});
      return out;
    }
    function caseAction(c){
      const b=ident(el('button','text-button sk-case-action',icon('upload'),'上传 Skill'),'caseSkills');
      b.type='button';b.onclick=()=>launch(c);
      function update(){
        const count=releasesOf(recordFor(c)).length;
        if(!count)return;
        b.replaceChildren(icon('package'),`关联 Skill · ${count}`);
        b.onclick=()=>document.getElementById('skills')?.scrollIntoView({block:'start'});
      }
      if(fetched)update();else load().then(()=>{if(b.isConnected)update();});
      return b;
    }
    function exportIndex(){
      const list=state().skill?catalogue.filter(m=>tabId(m)===state().skill):filtered();
      const d=showDialog('导出 Skill 目录');
      d.append(el('p','dialog-info',list.length?`导出 ${list.length} 个版本的名称、简介、来源 SOP 和公开下载地址，不包含文件内容。`:'当前没有可导出的公开 Skill。'));
      if(list.length)d.append(box('export-actions',btn('primary small','下载 JSON',()=>save('Case-SOP-Skills.json',JSON.stringify(list.map(m=>({...m,download:sourceURL+'skills/'+m.filename,sources:m.sources.map(s=>({...s,label:where(s,true)}))})),null,2),'application/json'),'download')));
    }
    function sourcePicker(selection,onChange,expand){
      const group=box('sk-picker'), chosen=box('sk-chosen'), results=box('sk-results');
      results.setAttribute('role','group');
      const search=label(el('input','sk-input'),'搜索来源 SOP');search.type='search';search.autocomplete='off';search.placeholder='搜案例名、作者或工具';
      const open=btn('text-button small','添加来源',()=>{drawer.hidden=!drawer.hidden;open.setAttribute('aria-expanded',String(!drawer.hidden));if(!drawer.hidden)search.focus();},'plus');
      open.setAttribute('aria-controls','otherSources');results.setAttribute('aria-label','可关联的制作拆解');
      const drawer=ident(box('sk-drawer',search,results),'otherSources');
      const title=el('strong','','来源 SOP');
      group.append(box('sk-toolbar',title,open),chosen,drawer);
      function draw(){
        title.textContent='来源 SOP · '+selection.size+' / '+limits.sources;
        chosen.replaceChildren();
        for(const [id,v] of selection){
          const c=workflow(id), menu=label(el('select','sk-input'),'关联步骤：'+c.title);
          menu.append(new Option('整套 SOP',''),...stepsOf(c).map(s=>new Option(`第 ${s.seq} 步 · ${s.name}`,s.id)));
          menu.value=v;menu.onchange=()=>{selection.set(id,menu.value);onChange();};
          const remove=label(btn('icon-action','',()=>{selection.delete(id);if(!selection.size)drawer.hidden=false;draw();onChange();},'cross'),'取消关联：'+c.title);
          chosen.append(box('sk-choice',img(cover(c),'',''),box('sk-choice-meta',el('strong','',c.title),menu),remove));
        }
        if(!selection.size)drawer.hidden=false;
        if(selection.size>=limits.sources)drawer.hidden=true;
        open.hidden=!selection.size || selection.size>=limits.sources;open.setAttribute('aria-expanded',String(!drawer.hidden));
        find();
      }
      function find(){
        const available=eligible.filter(c=>!selection.has(c.id) && matches([c.title,c.author,c.model,c.tools,c.kind].join(' '),search.value));
        results.replaceChildren();
        for(const c of available){
          const b=btn('sk-result','',()=>{if(selection.size>=limits.sources)return;selection.set(c.id,'');search.value='';drawer.hidden=true;draw();onChange();chosen.querySelector('.sk-choice:last-child select')?.focus({preventScroll:true});});
          b.append(img(cover(c),'',''),span('',span('sk-source-title',c.title),span('subline',`${c.kind} · ${c.model} · ${stepsOf(c).length} 步`)),icon('plus'));results.append(b);
        }
        if(!available.length)results.append(message('没有匹配的制作拆解，请换个关键词。'));
      }
      search.oninput=find;drawer.hidden=!!selection.size;draw();
      if(expand)requestAnimationFrame(()=>{if(search.isConnected)search.focus();});
      return group;
    }
    function launch(c=null,s=null,files=[],dir=false,expand=false){
      const selection=new Map(c?[[c.id,s?.id||'']]:[]);
      const d=showDialog('上传 Skill','sk-dialog');
      const form=box('sk-form');
      const info=message('文件只在当前页面读取，不会自动上传或安装。');
      const picked=box('sk-picked'), formBody=box('sk-fields'), review=box('sk-review');
      const status=message('','negative'), proceed=ident(btn('primary','核对发布内容',prepare,'right'),'reviewSkill');
      const actions=box('sk-footer',status,box('sk-actions',btn('text-button small','取消',()=>modal.close()),proceed));
      const drop=pickFiles(select,true), sources=sourcePicker(selection,update,expand);
      const title=label(el('input','sk-input'),'展示名');title.maxLength=80;
      const version=label(el('input','sk-input'),'版本号');version.maxLength=32;version.placeholder='1.0.0';
      const summary=el('p','sk-summary');
      const limit=el('p','subline','SKILL.md ≤ 256 KB · ZIP ≤ 16 MB · 解压后 ≤ 32 MB · 最多 256 个文件');
      const note=message('');
      formBody.append(box('sk-names',el('label','sk-field','展示名',title),el('label','sk-field','版本号',version)),summary,note);
      let data=null, serial=0, busy=false;
      function sync(){
        drop.hidden=limit.hidden=!!data;picked.hidden=formBody.hidden=!data;
        proceed.disabled=busy||!data||!selection.size||!title.value.trim()||!kit.versionOK(version.value.trim().replace(/^v/i,''));
      }
      function update(){
        status.textContent='';
        if(data && !kit.versionOK(version.value.trim().replace(/^v/i,'')))status.textContent='版本号请用 1.0.0 或 1.0.0-beta 等格式。';
        else if(data&&!selection.size)status.textContent='请选择一个来源 SOP。';
        sync();
      }
      title.oninput=version.oninput=update;
      async function select(chosen,folder){
        if(busy)return;
        const own=++serial;data=null;busy=true;status.textContent='';info.textContent='正在本机检查文件…';sync();
        try{
          if(folder)throw Error('上传整个目录，请点“选择文件夹”；也可先压缩成 ZIP。');
          await loadParsers();const draft=await kit.readSelection(chosen);
          if(own!==serial||!form.isConnected||!modal.open)return;
          data=draft;title.value=draft.name;version.value=draft.version;summary.textContent=draft.description;
          note.textContent=[draft.skipped?`已排除 ${draft.skipped} 项系统缓存。`:'',draft.unreadable?`${draft.unreadable} 项无法完整预览，请自行核对。`:''].filter(Boolean).join(' ');
          picked.replaceChildren(icon('package'),box('',el('strong','',draft.name),el('p','subline',`${draft.files.length} 个文件 · ${readable(draft.total)} · 仅本机`)),btn('text-button small','换文件',()=>{data=null;update();drop.querySelector('button')?.focus();}));
          info.textContent='名称和简介来自 SKILL.md。展示名与版本号不会改写原文件。';update();
        }catch(err){data=null;info.textContent='文件只在本机读取。';status.textContent=err.message||'文件读取失败。';}
        finally{if(own===serial){busy=false;sync();}}
      }
      async function prepare(){
        if(proceed.disabled||busy)return;
        busy=true;status.textContent='';proceed.textContent='正在校验…';form.inert=true;sync();
        try{
          const sources=[...selection].map(([id,step])=>({id,step}));
          const settings={title:title.value.trim(),version:version.value.trim().replace(/^v/i,''),sources};
          await load(true);
          if(problem||missing)throw Error('公开目录尚未读全，无法核对版本。请检查网络后重试。');
          if(catalogue.some(r=>kit.sameVersion(r,{name:data.name,version:settings.version})))throw Error('这个 Skill 的同一版本已经上架。请更换版本号，原版会保留。');
          const pkg=await kit.makePackage(data,settings);
          await kit.verifyPackage(pkg.bytes,pkg.filename);
          if(!form.isConnected||!modal.open)return;
          showReview(pkg);
        }catch(e){status.textContent=e.message||'发布包生成失败。';}
        finally{busy=false;form.inert=false;proceed.textContent='核对发布内容';sync();}
      }
      function showReview(pkg){
        const m=pkg.meta;
        form.hidden=true;review.hidden=false;document.getElementById('dialogTitle').textContent='核对发布内容';
        const consent=ident(el('input'),'confirmSkill');consent.type='checkbox';
        const send=ident(btn('primary','下载 ZIP 并前往 GitHub',()=>{
          if(!consent.checked ||send.disabled)return;
          send.disabled=true;save(pkg.filename,pkg.bytes);
          window.open(publishURL,'_blank','noopener,noreferrer');
          handoff(pkg);
        },'link'),'submitSkill');
        send.disabled=true;consent.onchange=()=>{send.disabled=!consent.checked;};
        const back=btn('secondary small','返回修改',()=>{form.hidden=false;review.hidden=true;review.replaceChildren();document.getElementById('dialogTitle').textContent='上传 Skill';proceed.focus();});
        const labels=m.sources.map(s=>el('li','',where(s,true)));
        const identity=message(`${m.name} · ${m.count} 个文件 · ZIP ${readable(pkg.bytes.length)}。从下拉列表切换文件，逐个核对脚本和附件。`);
        review.replaceChildren(box('sk-headline',el('h3','',m.title),span('sk-version','v'+m.version)),el('p','sk-summary',m.description),el('ul','sk-recap',...labels),
          identity,fileViewer(data),
          el('p','sk-caution','公开后，任何人都能下载，Git 会保留历史。请移除密钥、内网地址、个人信息和未授权素材。'+(data.unreadable?'部分附件不能完整预览，请在本机检查。':'')),
          el('label','sk-consent',consent,span('','我已核对所有文件，同意将这个版本公开到 GitHub。')),
          box('sk-footer',back,send));
        d.scrollTop=0;
      }
      function handoff(pkg){
        document.getElementById('dialogTitle').textContent='最后一步：提交发布包';
        const text=message('尚未确认上架。请在 GitHub 提交后回到这里检查。');
        const check=ident(btn('primary small','检查上架',async()=>{
          check.disabled=true;text.textContent='正在核对线上目录与文件…';
          try{
            await load(true);
            if(problem)throw Error(problem);
            const live=catalogue.find(m=>m.filename===pkg.filename);
            if(!live){text.textContent='线上还没读到这个包。请核对提交目录和文件名，等 Pages 构建完成后再检查，不必重复提交。';return;}
            const verified=await readPackage(live);
            if(verified.sha!==pkg.sha)throw Error('线上文件与本次准备的 ZIP 不一致。');
            if(!text.isConnected||!modal.open)return;
            text.textContent='已上架，线上 ZIP 与本机文件校验一致。';
            check.replaceWith(btn('primary small','查看已发布的 Skill',()=>go(live),'right'));
          }catch(e){text.textContent=e.message;}
          finally{check.disabled=false;}
        },'refresh'),'checkSkill');
        review.replaceChildren(el('h3','','发布包已生成，还未上传'),el('p','sk-package-name',pkg.filename),
          el('ol','sk-handoff',el('li','','在 GitHub 上传页登录有仓库写权限的账号，把刚下载的 ZIP 原样拖入，不要解压或改名。'),
            el('li','','确认目标是 3d-4d-case-sop / skills，点击 Commit changes 提交到 main。'),
            el('li','','返回这里检查上架状态。站点构建需要一些时间。')),
          box('sk-actions',link('打开 GitHub 上传页',publishURL,'secondary small'),btn('text-button small','重新下载 ZIP',()=>save(pkg.filename,pkg.bytes),'download')),
          box('sk-footer',text,check));d.scrollTop=0;
      }
      form.append(info,drop,limit,picked,formBody,sources,actions);d.append(form,review);sync();
      if(files.length||dir)select(files,dir);
    }
    return {render,caseBlock,caseAction,exportIndex};
  };
})(globalThis);
