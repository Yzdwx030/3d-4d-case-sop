/* Skill packages are ordinary ZIP archives. The catalogue reads only the ZIP comment;
   no extra files, rewritten instructions, or active content are added to the Skill. */
(function (root) {
  'use strict';
  const MiB = 1024 * 1024;
  const limits = { files: 256, expanded: 32 * MiB, archive: 16 * MiB, markdown: 256 * 1024, tail: 8192, sources: 6 };
  const magic = 'CaseSOP/1:';
  const utf8 = new TextEncoder();
  const decode = x => new TextDecoder('utf-8', {fatal:true}).decode(x);
  const nameOK = s => typeof s === 'string' && s.length <= 64 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s);
  const versionOK = s => typeof s === 'string' && s.length <= 32 && /^\d+(?:\.\d+){0,3}(?:-[a-z0-9]+(?:[.-][a-z0-9]+)*)?$/.test(s);
  const fileOK = s => typeof s === 'string' && /^sop-[a-z0-9-]{1,64}-v[0-9][0-9a-z.-]{0,31}-[a-f0-9]{20}\.zip$/.test(s);
  const cleanText = (s,n) => typeof s === 'string' && s.trim() && s.length <= n && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s);
  const display = s => typeof s === 'string' ? s.replace(/\s+/g,' ').trim() : '';
  function check(ok, message='压缩包损坏，或不是受支持的 ZIP。请重新压缩后再试。') {
    if (!ok) throw new Error(message);
  }
  const readable = n => n < 1024 ? n+' B' : n < MiB ? +(n/1024).toFixed(1)+' KB' : +(n/MiB).toFixed(1)+' MB';
  const filePrefix = m => `sop-${m.name}-v${m.version}-`;
  const sameVersion = (a,b) => a.name === b.name && a.version === b.version;
  const bytesView = a => new DataView(a.buffer,a.byteOffset,a.byteLength);
  async function fingerprint(data) {
    check(root.crypto?.subtle,'请在 HTTPS 的原站打开，才能校验文件。');
    const bytes = new Uint8Array(await root.crypto.subtle.digest('SHA-256',data));
    return Array.from(bytes, b=>b.toString(16).padStart(2,'0')).join('');
  }
  function inspectPath(path) {
    check(path && path.length <= 240 && !/[\x00-\x1f\x7f<>:"|?*\u202a-\u202e\u2066-\u2069\ufffd]/.test(path), '文件路径过长或含有不安全的字符。');
    const parts = path.split('/');
    check(parts.every(p=>p && p !== '..' && p !== '.' && !/[ .]$/.test(p) && !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p)), '请移除绝对路径、上级目录或系统保留文件名。');
    if(parts.some(s=>/^(?:__MACOSX|\.DS_Store|Thumbs\.db|__pycache__|\.pytest_cache|desktop\.ini|\._.+)$/i.test(s)))return false;
    check(!parts.some(s=>/^\.|^(?:node_modules|credentials?(?:\..*)?|secrets?(?:\..*)?|id_(?:rsa|dsa|ed25519|ecdsa)(?:\..*)?)$/i.test(s)), '含隐藏目录、依赖目录或疑似私密文件：'+path+'。请先移出后再选。');
    check(!/\.(?:pem|key|pfx|p12|jks|kdbx|exe|msi|com|dll|scr|lnk|url|so|dylib|pyc|zip|7z|rar|tar|tgz|gz|skill)$/i.test(path),'请移除密钥、二进制程序、快捷方式或嵌套压缩包：'+path);
    return true;
  }
  function inspectText(text, path) {
    const privateMaterial = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|\b(?:github_pat_|gh[pousr]_|sk-(?:proj-)?)[\w-]{24,}|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|https?:\/\/[^\s/@:]+:[^\s/@]+@|\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password)\s*[:=]\s*["']?[a-z0-9_+./-]{16,}/i;
    check(!privateMaterial.test(text),'在 '+path+' 中发现疑似密钥或登录信息。请在原文件中移除后重新选择。');
  }
  const crcTable = Uint32Array.from({length:256},(_,n)=>{
    for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);
    return n>>>0;
  });
  function crc32(bytes){let sum=-1;for(const n of bytes)sum=(sum>>>8)^crcTable[(sum^n)&255];return (sum^-1)>>>0;}
  function endRecord(bytes) {
    const d=bytesView(bytes);
    for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--){
      if(d.getUint32(i,true)===0x06054b50 && i+22+d.getUint16(i+20,true)===bytes.length)return i;
    }
    throw Error('找不到完整的 ZIP 目录，请检查压缩格式。');
  }
  // Check the directory and bound the output before allocating any decompression buffer.
  // Repack only the entries actually shown in the review. Never extract paths onto disk.
  function unzip(bytes) {
    check(bytes.length>0 && bytes.length<=limits.archive,'ZIP 不能为空，且不能超过 16 MB。');
    const d=bytesView(bytes), u16=i=>d.getUint16(i,true), u32=i=>d.getUint32(i,true);
    const end=endRecord(bytes), count=u16(end+10);
    check(!u16(end+4) && !u16(end+6) && count===u16(end+8) && count>0 && count<=512,'仅支持不分卷的普通 ZIP，每包最多 512 个文件和目录项。');
    let pos=u32(end+16), total=0, packed=0;
    check(pos+u32(end+12)===end);
    const files=[];
    for(let i=0;i<count;i++){
      check(pos+46<=end && u32(pos)===0x02014b50);
      const length=u16(pos+28), flags=u16(pos+8), method=u16(pos+10), attrs=u32(pos+38)>>>16;
      const crc=u32(pos+16), size=u32(pos+24), compressed=u32(pos+20), start=u32(pos+42);
      const next=pos+46+length+u16(pos+30)+u16(pos+32);
      check(length && length<=1024 && next<=end && start+30<=u32(end+16) && u32(start)===0x04034b50);
      check(!((flags|u16(start+6)) & 1),'不支持加密 ZIP，请先移除密码。');
      check((method===0 || method===8) && method===u16(start+8),'请使用标准 ZIP（存储或 Deflate 压缩）。');
      const kind=attrs & 0xf000;
      check(!kind || kind===0x4000 || kind===0x8000,'不支持符号链接或特殊文件。');
      let path;
      try{path=decode(bytes.subarray(pos+46,pos+46+length)).replace(/\\/g,'/');}
      catch{throw Error('压缩包中的文件名不是 UTF-8，请改用“选择文件夹”。');}
      const at=start+30+u16(start+26)+u16(start+28);
      check(at+compressed<=u32(end+16) && (method!==0 || compressed===size));
      total+=size;packed+=compressed;
      check(total<=limits.expanded && packed<=limits.archive,'解压后总量不得超过 32 MB，压缩后不得超过 16 MB。');
      pos=next;
      if(path.endsWith('/')){check(!size);continue;}
      const part=bytes.subarray(at,at+compressed);
      let data;
      try{data=method===0?part:root.fflate.inflateSync(part,{out:new Uint8Array(size+1)});}
      catch{throw Error('ZIP 没有解压成功，请换用“选择文件夹”。');}
      check(data.length===size && crc32(data)===crc,'压缩包中的文件校验失败，请重新打包。');
      files.push({path,data,executable:Boolean(attrs&0o111)});
    }
    check(pos===end);
    return files;
  }
  function readHeader(markdown){
    const text=markdown.replace(/\r\n?/g,'\n');
    const header=text.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
    check(header,'SKILL.md 需要以两行 --- 包围的 YAML 信息开头，包含 name 和 description。');
    check(header[1].length<=16384 && text.slice(header[0].length).trim(),'文件头过长或没有操作说明，请检查 SKILL.md 正文。');
    let yaml;
    try{yaml=root.jsyaml.load(header[1],{schema:root.jsyaml.FAILSAFE_SCHEMA});}catch{throw Error('无法解析 SKILL.md 的 YAML 信息。请检查缩进、引号和重复字段。');}
    const name=display(yaml?.name), description=display(yaml?.description);
    check(nameOK(name),'name 需要 1–64 个小写字母、数字或单连字符，不能以连字符开头或结尾。');
    check(description && description.length<=1024,'请检查 description，需有 1–1024 个字符。');
    const version=display(yaml?.version||yaml?.metadata?.version).replace(/^v/i,'');
    return {name,description,version:versionOK(version)?version:'1.0.0'};
  }
  function normalize(entries){
    const seen=new Set(), kept=[];
    let total=0;
    for(const row of entries){
      const path=row.path.normalize('NFC');
      if(!inspectPath(path))continue;
      const key=path.toLowerCase();
      check(!seen.has(key),'包中有同名文件：'+path+'。');seen.add(key);
      total+=row.data.length;
      check(total<=limits.expanded && kept.length<limits.files,'每个 Skill 最多 256 个文件，合计不得超过 32 MB。');
      kept.push({...row,path});
    }
    const manifests=kept.filter(f=>/(^|\/)SKILL\.md$/i.test(f.path));
    check(manifests.length===1,manifests.length?'一个包只能放一个 Skill，请分别上传。':'没有找到 SKILL.md，请选择它所在的目录或 ZIP。');
    const main=manifests[0], parent=main.path.slice(0,main.path.lastIndexOf('/')+1);
    check(main.data.length>0 && main.data.length<=limits.markdown,'SKILL.md 不能为空，且不能超过 256 KB。');
    check(kept.every(f=>f.path.startsWith(parent)),'包中有 SKILL.md 所在目录以外的文件，请仅选择对应的 Skill 目录。');
    let markdown;
    try{markdown=decode(main.data);}catch{throw Error('请把 SKILL.md 保存为 UTF-8。');}
    check(!markdown.includes('\u0000'),'SKILL.md 必须为 UTF-8 文本。');
    const header=readHeader(markdown);
    inspectPath(header.name);
    const files=kept.map(f=>{
      const path=f===main?'SKILL.md':f.path.slice(parent.length);
      const parts=path.split('/');
      for(let i=1;i<parts.length;i++)check(!seen.has((parent+parts.slice(0,i).join('/')).toLowerCase()),'存在文件与文件夹同名的路径，请先整理。');
      let text=null;
      try{const value=decode(f.data);if(!value.includes('\u0000'))text=value;}catch{}
      if(text!=null)inspectText(text,path);
      return {path,data:f.data,executable:f.executable,preview:text==null?null:text.slice(0,limits.markdown),truncated:text!=null && text.length>limits.markdown};
    }).sort((a,b)=>Number(b.path==='SKILL.md')-Number(a.path==='SKILL.md')||a.path.localeCompare(b.path,'en'));
    return {...header,files,total,markdown,skipped:entries.length-files.length,unreadable:files.filter(f=>f.preview==null||f.truncated).length};
  }
  function requireParser(){check(root.fflate?.zipSync && root.jsyaml?.load,'文件解析组件没有加载。请刷新页面后重试。');}
  async function readSelection(files){
    requireParser();
    const list=Array.from(files), file=list[0];
    check(file,'没有选到文件。');
    if(list.length===1 && !file.webkitRelativePath){
      if(/\.(zip|skill)$/i.test(file.name)){
        check(file.size<=limits.archive,'ZIP 或 .skill 不得超过 16 MB。');
        return normalize(unzip(new Uint8Array(await file.arrayBuffer())));
      }
      check(/^SKILL\.md$/i.test(file.name),'请选择 SKILL.md、ZIP、.skill 包，或点“选择文件夹”。');
      check(file.size<=limits.markdown,'SKILL.md 不得超过 256 KB。');
    }else check(list.every(f=>f.webkitRelativePath),'一次只上传一个 Skill。多个文件请选完整目录或打成 ZIP。');
    check(list.length<=512 && list.reduce((n,f)=>n+f.size,0)<=limits.expanded,'目录过大，请仅选择一个 Skill 文件夹（最多 32 MB）。');
    const rows=[];
    for(const f of list){
      const path=f.webkitRelativePath?f.webkitRelativePath.slice(f.webkitRelativePath.indexOf('/')+1):f.name;
      rows.push({path,data:new Uint8Array(await f.arrayBuffer()),executable:false});
    }
    return normalize(rows);
  }
  function validateMeta(m){
    const safeID=x=>typeof x==='string' && /^[a-zA-Z0-9_-]{1,100}$/.test(x);
    check(m && nameOK(m.name) && versionOK(m.version),'版本号请使用 1.0、1.2.0 或 2.0.0-beta 等格式。');
    check(cleanText(m.title,80) && cleanText(m.description,1024),'请检查展示名或简介。');
    check(typeof m.created==='string' && Number.isFinite(Date.parse(m.created)) && m.created===new Date(m.created).toISOString(),'发布时间无效。');
    check(Number.isInteger(m.count) && m.count>0 && m.count<=limits.files && Number.isInteger(m.bytes) && m.bytes>0 && m.bytes<=limits.expanded,'文件数量或大小无效。');
    check(Array.isArray(m.sources) && m.sources.length>=1 && m.sources.length<=limits.sources && m.sources.every(s=>s && safeID(s.id) && (s.step===''||safeID(s.step))) && new Set(m.sources.map(s=>s.id)).size===m.sources.length,'请关联 1–6 个不同的来源 SOP。');
    return m;
  }
  function readSummary(tail,filename){
    check(fileOK(filename),'不是 SOP 发布包。');
    const raw=decode(tail.subarray(endRecord(tail)+22));
    check(raw.startsWith(magic),'ZIP 缺少关联信息，请使用本站生成的发布包。');
    const m=validateMeta(JSON.parse(raw.slice(magic.length)));
    check(filename.startsWith(filePrefix(m)) && filename.length===filePrefix(m).length+24,'请保留下载时的文件名。');
    return {...m,filename};
  }
  async function makePackage(draft,{title,version,sources}){
    requireParser();
    const meta=validateMeta({name:draft.name,title:display(title),description:draft.description,version,sources:sources.map(s=>({id:s.id,step:s.step||''})),created:new Date().toISOString(),bytes:draft.total,count:draft.files.length});
    inspectText(meta.title,'展示名');
    const comment=utf8.encode(magic+JSON.stringify(meta));
    check(comment.length<=limits.tail-22,'上架信息过长，请缩短展示名或简介。');
    const content=Object.create(null);
    for(const f of draft.files)content[draft.name+'/'+f.path]=[f.data,{os:3,attrs:(f.executable?0o100755:0o100644)<<16}];
    const zip=root.fflate.zipSync(content,{level:6});
    check(zip.length+comment.length<=limits.archive,'生成的 ZIP 超过 16 MB，请先精简附件。');
    const bytes=new Uint8Array(zip.length+comment.length);
    bytes.set(zip);bytesView(bytes).setUint16(zip.length-2,comment.length,true);bytes.set(comment,zip.length);
    const sha=await fingerprint(bytes), filename=filePrefix(meta)+sha.slice(0,20)+'.zip';
    return {bytes,sha,meta:readSummary(bytes.subarray(-limits.tail),filename),filename};
  }
  async function verifyPackage(bytes,filename){
    requireParser();
    const meta=readSummary(bytes.subarray(-limits.tail),filename);
    check(bytes.length<=limits.archive,'下载的文件过大。');
    const sha=await fingerprint(bytes);
    check(filename===filePrefix(meta)+sha.slice(0,20)+'.zip','包名与内容校验不符，请向发布者核实。');
    const data=normalize(unzip(bytes));
    check(!data.skipped && meta.count===data.files.length && meta.bytes===data.total && meta.name===data.name && meta.description===data.description,'发布信息与文件不一致，请向发布者核实。');
    return {meta,data,sha,bytes};
  }
  root.SopPackage=Object.freeze({limits,versionOK,fileOK,sameVersion,readable,readSelection,readSummary,makePackage,verifyPackage});
})(globalThis);
