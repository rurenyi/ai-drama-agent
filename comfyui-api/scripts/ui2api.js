#!/usr/bin/env node
// UI workflow.json -> ComfyUI API graph, local converter (keeps large graphs out of chat context).
// Connections come from UI input sockets that carry a link, resolved through Reroute / Set-Get buses /
// bypassed nodes. Widgets come from the node's declared input order (widget-typed entries only), mapped
// positionally onto widgets_values; frontend companion widgets (seed control, dynamic-combo sub-fields)
// are skipped when their value contradicts the declared widget type.
const fs=require('fs'),path=require('path');
const SERVER=process.env.COMFY||'http://127.0.0.1:8188';
const CACHE=path.join(__dirname,'objinfo.json');
const DROP=new Set(['Note','MarkdownNote','忽略多组孤海']);
const LOCAL=new Set(['SetNode','GetNode','Reroute']);
const WIDGET=new Set(['INT','FLOAT','STRING','BOOLEAN','COMBO','SECRET','COLOR','SLIDER','IMAGEUPLOAD','COMFY_DYNAMICCOMBO_V3']);
const COMPANION=/^(fix|inc|decr|auto|manual)/i;
const EXTRA_WIDGET={BlockSparseAttention:{after:'selection',add:['selection.tau']}};

function parseArgs(a){const o={};for(let i=0;i<a.length;i++){if(a[i].startsWith('--')){const k=a[i].slice(2),v=a[i+1];if(v&&!v.startsWith('--')){o[k]=v;i++;}else o[k]=true;}}return o;}
const args=parseArgs(process.argv.slice(2));
const inPath=path.resolve(args.in||'');
const outPath=args.out?path.resolve(args.out):inPath.replace(/workflow\.json$/,'api.json');

async function main(){
  const g=JSON.parse(fs.readFileSync(inPath,'utf8'));
  if(!g.nodes)throw new Error('not a UI graph');
  const nodesById={},linksById={};
  for(const n of g.nodes)nodesById[n.id]=n;
  for(const l of (g.links||[]))linksById[l[0]]=l;
  const kept={};
  for(const n of g.nodes)if((n.mode||0)!==4&&!DROP.has(n.type))kept[n.id]=n;

  const cache=fs.existsSync(CACHE)?JSON.parse(fs.readFileSync(CACHE,'utf8')):{};
  const types=[...new Set(Object.values(kept).map(n=>n.type))].filter(t=>!cache[t]&&!LOCAL.has(t));
  for(const t of types){
    const r=await fetch(SERVER+'/object_info/'+encodeURIComponent(t));
    const j=r.ok?await r.json():null;
    cache[t]=(j&&j[t])?j[t]:null;
    if(!cache[t])throw new Error('no object_info for node type '+t);
  }
  fs.writeFileSync(CACHE,JSON.stringify(cache),'utf8');

  const activeSets={};
  for(const n of Object.values(kept))if(n.type==='SetNode'){const nm=(n.widgets_values||[])[0];if(nm)activeSets[nm]=n;}
  function resolveLink(id,depth){
    if(!id||depth>25)return null;
    const l=linksById[id];if(!l)return null;
    const on=nodesById[l[1]];if(!on)return null;
    if(on.type==='Reroute'){const s=(on.inputs||[])[0];return s?resolveLink(s.link,depth+1):null;}
    if((on.mode||0)===4){const s=(on.inputs||[]).find(i=>i.link!=null);return s?resolveLink(s.link,depth+1):null;}
    if(on.type==='GetNode'){
      const nm=(on.widgets_values||[])[0];const sn=activeSets[nm];if(!sn)return null;
      const s=(sn.inputs||[]).find(i=>i.link!=null);
      return s?resolveLink(s.link,depth+1):[String(sn.id),0];
    }
    return [String(l[1]),l[2]];
  }
  function specOf(spec,name){
    const req=(spec.input&&spec.input.required)||{},opt=(spec.input&&spec.input.optional)||{};
    if(req[name]||opt[name])return req[name]||opt[name];
    const i=name.lastIndexOf('.');
    if(i>0)return specOf(spec,name.slice(0,i));
    return null;
  }
  function isWidgetType(d){
    if(!d)return false;
    const t=Array.isArray(d)?d[0]:d;
    if(Array.isArray(t))return true;
    return typeof t==='string'&&WIDGET.has(t.toUpperCase());
  }
  function typeKind(d){
    const t=Array.isArray(d)?d[0]:d;
    if(Array.isArray(t))return 'COMBO';
    return typeof t==='string'?t.toUpperCase():'OTHER';
  }
  const out={};
  for(const n of Object.values(kept)){
    if(LOCAL.has(n.type))continue;
    const spec=cache[n.type];
    const inputs={};
    for(const s of (n.inputs||[])){
      const lid=s.link!=null?s.link:((s.links&&s.links.length)?s.links[s.links.length-1]:null);
      if(lid==null)continue;
      const ref=resolveLink(lid,0);
      if(ref)inputs[s.name]=ref;
    }
    const io=(spec.input&&spec.input.required)||{},op=(spec.input&&spec.input.optional)||{};
    let ord=(spec.input_order&&[...(spec.input_order.required||[]),...(spec.input_order.optional||[])])
      ||Object.keys(io).concat(Object.keys(op));
    ord=ord.filter((x,i)=>ord.indexOf(x)===i);
    let widgetNames=ord.filter(name=>isWidgetType(specOf(spec,name)));
    const ex=EXTRA_WIDGET[n.type];
    if(ex){const i=widgetNames.indexOf(ex.after);if(i>=0)widgetNames=[...widgetNames.slice(0,i+1),...ex.add,...widgetNames.slice(i+1)];}
    const wv=n.widgets_values;
    if(Array.isArray(wv)){
      let p=0;
      for(const name of widgetNames){
        if(p>=wv.length)break;
        const d=specOf(spec,name),kind=typeKind(d);
        const numeric=(kind==='INT'||kind==='FLOAT'),bool=(kind==='BOOLEAN');
        let v=wv[p],guard=0;
        while(guard++<3){
          const bad=(numeric&&typeof v!=='number')||(bool&&typeof v!=='boolean')||(!numeric&&!bool&&typeof v==='string'&&COMPANION.test(v));
          if(!bad)break;
          p++;if(p>=wv.length){v=undefined;break;}
          v=wv[p];
        }
        p++;
        if(v===undefined||v===null)continue;
        if(name in inputs)continue;
        const s=(n.inputs||[]).find(x=>x.name===name);
        if(s&&(s.link!=null||(s.links&&s.links.length)))continue;
        inputs[name]=v;
      }
    }else if(wv){
      for(const k of Object.keys(wv)){
        const v=wv[k];
        if(v===undefined||v===null||v==='')continue;
        if(typeof v==='object')continue;
        if(k in inputs)continue;
        inputs[k]=v;
      }
    }
    out[String(n.id)]={class_type:n.type,inputs,_meta:{title:(n.title||n.type)}};
  }
  for(const node of Object.values(out))for(const k of Object.keys(node.inputs)){
    const v=node.inputs[k];if(Array.isArray(v)&&!out[String(v[0])])delete node.inputs[k];
  }
  fs.writeFileSync(outPath,JSON.stringify(out,null,1),'utf8');
  console.log('api nodes',Object.keys(out).length);
  if(args.digest)for(const id of Object.keys(out).sort((a,b)=>a-b)){
    const o=out[id];
    console.log(id,o.class_type,Object.keys(o.inputs).sort().map(k=>{const v=o.inputs[k];
      return k+'='+(Array.isArray(v)?v[0]+':'+v[1]:(typeof v==='string'?JSON.stringify(v.slice(0,22)):String(v)));}).join(' '));
  }
}
main().catch(e=>{console.error('FAIL',e.message);process.exit(1);});
