import { View,div,svg } from "gpui-kit";
import { h_flex,v_flex,InputState,Input,Popover,TextView,ScrollHandle,Scrollbar } from "gpui-base";
import { props,theme,checking,layout,window as win,openOverlay,closeOverlay,notify,nextCommand,run,focused,panes,settings } from "herdr";
import { location,scan,currentProjects,loadProjects,resetHosts,description } from "./sources.js";

const glyph=(n,size=14)=>svg("mods/"+(["search","x","chevron-down","chevron-right","check","clock","folder","server","monitor","layers","git-branch"].includes(n)?"workspace-chrome":"herdr-git-workspace-forge")+"/"+n+".svg").size(size).flex_none();
const txt=(s,c,size=12)=>div().text_size(size).text_color(c).truncate().child(String(s));
const spacer=()=>div().flex_1().min_w(0);
const rule=t=>div().flex_none().h(1).bg(t.border);
const states={open:"Open",closed:"Closed",merged:"Merged",all:"All"};
const orders={updated:"Recently updated",created:"Newest first",oldest:"Oldest first",comments:"Most discussed",title:"Title A–Z"};
const icons={Passed:"passed",Failed:"failed",Pending:"pending",Manual:"manual",Skipped:"skipped"};
const tone=(t,ci)=>({Passed:t.ansi2,Failed:t.ansi1,Pending:t.ansi3,Manual:t.ansi5,Skipped:t.muted})[ci]||t.muted;
const relative=ms=>{
  const s=(Date.now()-ms)/1000;
  return !Number.isFinite(s)?"":s<60?"now":s<3600?Math.floor(s/60)+"m":s<86400?Math.floor(s/3600)+"h":s<604800?Math.floor(s/86400)+"d":s<31536000?Math.floor(s/604800)+"w":Math.floor(s/31536000)+"y";
};
const shown=(n,k)=>n?.id==="panel"?!n.hidden&&n.children?.[0]?.active===k:n?.children?.some(c=>shown(c,k));
const findNode=(n,id)=>!n?null:n.id===id?n:n.children?.reduce((hit,c)=>hit||findNode(c,id),null)||null;
const panelWidth=(fallback=368)=>{
  try{
    const px=findNode(layout(),"panel")?.size?.px;
    return typeof px==="number"&&Number.isFinite(px)&&px>0?px:fallback;
  }catch{return fallback;}
};
const listCache=globalThis[Symbol.for("herdr-git-workspace-forge.lists")]??=new Map();
const descriptions=globalThis[Symbol.for("herdr-git-workspace-forge.body.v1")]??=new Map();
const scans=globalThis[Symbol.for("herdr-git-workspace-forge.scans")]??=new Map();
const btn=(id,icon,name,hint,fn,on=false,h=27)=>{
  const t=theme();
  return h_flex().id(id).h(h).px(name?8:6).gap(6).items_center().flex_none().rounded(6)
    .accessibility_label(hint).cursor_pointer().text_size(12)
    .when(on,e=>e.bg(t.selected)).text_color(on?t.foreground:t.muted).hover(s=>s.bg(t.hover).text_color(t.foreground))
    .on_click((_e,cx)=>fn(cx)).when(!!icon,e=>e.child(glyph(icon))).when(!!name,e=>e.child(name));
};
const ciBadge=(v,t,compact=false)=>h_flex().id("ci-"+v.uid).flex_none().gap(4).items_center().px(6).h(21)
  .rounded(6).bg(tone(t,v.ci).slice(0,7)+"16").text_color(tone(t,v.ci)).text_size(11.5)
  .accessibility_label("CI · "+v.ci).child(glyph(icons[v.ci],13)).when(!compact,e=>e.child(v.ci))
  .when(!!v.checks,e=>e.cursor_pointer().on_click((_ev,cx)=>{cx.stop_propagation();cx.open_url(v.checks);}));
const stateIcon=(v,t)=>glyph(v.state==="merged"?"merge":v.state==="closed"?(v.source?"closed-pr":"closed"):v.draft?"draft":v.source?"prs":"issues",16)
  .text_color(v.state==="merged"?t.ansi5:v.state==="closed"?(v.source?t.ansi1:t.ansi5):v.draft?t.dim:t.ansi2);
const short=v=>v.path.split("/").pop();

export function filterRows(rows,f,search,order) {
  const terms=search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const keep=rows.filter(v=>{
    if(f.repo&&v.repo!==f.repo||f.author&&v.author!==f.author||f.label&&!v.labels.includes(f.label))return false;
    if(f.assignee&&(f.assignee==="Unassigned"?v.assignees.length:!v.assignees.includes(f.assignee)))return false;
    if(f.ci&&(v.ci||"No CI")!==f.ci || f.type&&(v.draft?"Draft":"Ready")!==f.type)return false;
    if(!terms.length)return true;
    const text=[v.repo,v.title,v.number,"#"+v.id,"@"+v.author,v.source,v.target,...v.labels,...v.assignees].join(" ").toLowerCase();
    return terms.every(x=>text.includes(x));
  });
  return keep.sort((a,b)=>(order==="oldest"?a.created-b.created:order==="created"?b.created-a.created:
    order==="title"?a.title.localeCompare(b.title):order==="comments"?b.comments-a.comments:0)||b.updated-a.updated||b.id-a.id);
}

// Independent retained thumb: scrolling changes this tiny view, not the Markdown
// document or every list row. The native scrollbar handles dragging invisibly.
class Thumb extends View {
  init(){this.data={};this.lastY=2;this.lastH=0;}
  update(data){
    this.data=data||{};
    if(this.data.h){this.lastY=this.data.y;this.lastH=this.data.h;}
  }
  render(){
    const {h,hover}=this.data,visible=!!h;
    return div().size_full().relative().child(div().id("thumb").absolute().right(2).top(this.lastY)
      .w(hover?5:3).h(this.lastH).rounded(3).bg(theme().muted)
      .opacity(visible?(hover?0.75:0.48):0)
      .transition("width",100).transition("opacity",140));
  }
}
function scrollMark(handle,hover) {
  const view=handle.viewport_size().height,content=handle.content_size().height;
  if(view<20||content<view+1)return {};
  const h=Math.min(view-4,Math.max(28,(view-4)*view/content));
  const progress=Math.max(0,Math.min(1,handle.offset().y/(content-view)));
  return {y:Math.round(2+progress*(view-4-h)),h:Math.round(h),hover};
}


export default class Forge extends View {
  init(_,cx) {
    const p=props()||{};
    this.thumb=cx.new(Thumb);
    if(p.item) {
      this.item=p.item;this.kind=p.kind;this.on=p.on;this.overlay=p.overlay;
      this.width=p.overlay?920:480;this.expanded=false;
      this.readerScroll=ScrollHandle.new();
      if(!checking())this.loadBody(cx);
      return;
    }
    this.scroll=ScrollHandle.new();this.offset=0;this.viewHeight=1024;
    this.kind=p.kind||"prs";this.pr=this.kind==="prs";
    this.state="open";this.grouped=localStorage.getItem(this.kind+".view")!=="list";
    this.order=localStorage.getItem(this.kind+".sort")||"updated";
    this.width=panelWidth();this.collapsed=new Set();this.filters={};this.pages=new Map();this.next=0;
    this.showLoading=false;
    this.input=InputState.new({placeholder:"Search title, #number, author…"});
    this.input.on("change",(_,cx)=>{if(this.silentInput)return;this.collapsed.clear();this.resetScroll();cx.notify();});
    if(checking())return;
    this.tick(cx);
    cx.timer.every(400,cx=>this.tick(cx));
    cx.spawn(async cx=>{for(;;){
      const cmd=await nextCommand();
      if(!shown(layout(),this.kind))continue;
      if(cmd==="top"||cmd==="bottom"){
        this.scroll.scroll_to_item(cmd==="top"?0:Math.max(0,(this.childCount||1)-1));
        this.tracking(cx);cx.notify();
      }
      if(cmd==="refresh")this.refresh(cx,true);
      if(states[cmd]&&(this.pr||cmd!=="merged"))this.changeState(cmd,cx);
      if(cmd==="preview"&&this.rows()[0])this.open(this.rows()[0]);
    }});
  }
  changeState(k,cx) {
    if(this.state!==k){this.state=k;this.collapsed.clear();this.resetScroll();this.refresh(cx);}
  }
  tick(cx) {
    if(!shown(layout(),this.kind)||win()?.visible===false)return;
    if(this.windowed)this.measureList(this.scroll.offset().y,cx);
    const key=JSON.stringify(location());
    if(key!==this.key||!this.busy&&Date.now()>this.next&&win()?.active!==false)this.refresh(cx);
  }
  switchLocation(cx) {
    const at=location(),key=JSON.stringify(at),kind=this.kind,state=this.state;
    const cacheKey=JSON.stringify([key,kind,state]),saved=listCache.get(cacheKey);
    this.key=key;this.at=at;this.resetScroll();this.filters={};
    if(this.input.value()){
      this.silentInput=true;
      try{this.input.set_value("");}finally{this.silentInput=false;}
    }
    this.collapsed.clear();this.info=saved?.info||null;
    this.pages=new Map(saved?.pages||[]);
    this.derived=null;this.error="";
    this.ticket={};
    this.loadingTimer?.cancel();this.loadingTimer=null;this.showLoading=false;
    this.deferred?.cancel();this.deferred=null;
    if(saved&&Date.now()-saved.time<60000){
      this.next=saved.time+60000;this.busy=false;
      return;
    }
    this.busy=true;this.next=Date.now()+90000;
    const ticket=this.ticket;
    this.deferred=cx.timer.after(0,cx=>{
      this.deferred=null;
      if(this.ticket!==ticket)return;
      this.refresh(cx,false,false,true);
    });
  }
  refresh(cx,force=false,more=false,quiet=false) {
    const at=location(),key=JSON.stringify(at),kind=this.kind,state=this.state;
    const cacheKey=JSON.stringify([key,kind,state]),saved=listCache.get(cacheKey);
    this.deferred?.cancel();this.deferred=null;
    if(this.key!==key) {
      this.key=key;this.at=at;this.resetScroll();this.filters={};
      if(this.input.value()){
        this.silentInput=true;
        try{this.input.set_value("");}finally{this.silentInput=false;}
      }
      this.collapsed.clear();this.info=null;
    }
    const ticket=this.ticket={},active=()=>this.ticket===ticket;
    this.loadingTimer?.cancel();this.loadingTimer=null;this.showLoading=false;
    if(!more) {
      this.pages=new Map(saved?.pages||[]);
      this.derived=null;
      this.info=saved?.info||this.info;
      if(force)resetHosts();
      if(!force&&saved&&Date.now()-saved.time<60000){
        this.next=saved.time+60000;this.busy=false;this.error="";
        if(!quiet)cx.notify();
        return;
      }
    }
    this.error="";this.busy=true;this.next=Date.now()+90000;
    this.loadingTimer=cx.timer.after(150,cx=>{
      if(!active()||!this.busy)return;
      this.loadingTimer=null;this.showLoading=true;cx.notify();
    });
    cx.spawn(async cx=>{
      let repaint,valid,scanned=false;
      const started=new Set(),pending=new Map();
      const flush=()=>{
        repaint=null;
        if(!active()||!pending.size)return;
        for(const [k,page] of pending)if(!valid||valid.has(k))this.pages.set(k,page);
        pending.clear();this.derived=null;
      };
      const emit=(project,page)=>{
        if(!active()||valid&&!valid.has(project.key))return;
        pending.set(project.key,page);
        if(!this.pages.size){flush();cx.notify();}
        else if(!repaint)repaint=cx.timer.after(100,cx=>{if(active()){flush();cx.notify();}});
      };
      const load=projects=>{
        const todo=projects.filter(p=>!started.has(p.key));
        for(const p of todo)started.add(p.key);
        return loadProjects(todo,at,kind,state,this.pages,more,active,emit);
      };
      try {
        const cached=scans.get(key);
        const reuse=!force&&cached?.info&&(more||Date.now()-cached.time<120000);
        let discovery;
        if(!reuse) {
          discovery=cached?.task||scan(at);
          scans.set(key,{...cached,task:discovery});
        }
        // The focused project can display results while the rest of a large
        // workspace is still being enumerated on the server.
        const early=!reuse&&!this.pages.size?currentProjects(at).then(ps=>{
          if(active()&&!scanned&&ps.length)return load(ps.slice(0,1));
        }).catch(()=>{}):null;
        let info;
        try {
          info=reuse?cached.info:await discovery;
          if(!reuse)scans.set(key,{time:Date.now(),info});
        } finally {
          scanned=true;
          if(discovery&&scans.get(key)?.task===discovery)scans.delete(key);
        }
        if(!active())return;
        if(scans.size>15)scans.delete(scans.keys().next().value);
        const prevInfo=this.info;
        this.info=info;
        valid=new Set(info.projects.map(p=>p.key));
        let pruned=false;
        for(const k of this.pages.keys())if(!valid.has(k)){this.pages.delete(k);pruned=true;}
        if(pruned)this.derived=null;
        const infoChanged=prevInfo?.count!==info.count||prevInfo?.projects?.length!==info.projects.length;
        if(this.showLoading||pruned||(this.pages.size>0&&infoChanged))cx.notify();
        await Promise.all([started.size?early:null,load(info.projects)]);
        if(active()) {
          flush();
          listCache.set(cacheKey,{time:Date.now(),pages:new Map(this.pages),info});
          if(listCache.size>18)listCache.delete(listCache.keys().next().value);
        }
      }catch(e){if(active())this.error="Couldn’t scan this folder. Check the connection and retry.";}
      finally{
        repaint?.cancel();
        if(active()){
          this.loadingTimer?.cancel();this.loadingTimer=null;this.showLoading=false;
          flush();this.busy=false;this.next=Date.now()+90000;cx.notify();
        }
      }
    });
    if(!quiet)cx.notify();
  }

  rows(){return [...this.pages.values()].flatMap(p=>p.rows||[]);}
  open(item) {
    openOverlay({mod:"herdr-git-workspace-forge",kind:"dialog",frame:"none",width:0.94,height:0.94,props:{item,kind:this.kind,on:this.at.on}});
  }
  menu(id,trigger,entries,select,w=210) {
    const t=theme();
    return Popover.new(id).open(this.pop===id).anchor("top_right")
      .on_open_change((v,cx)=>{if(v||this.pop===id){this.pop=v?id:null;this.sub=null;cx.notify();}})
      .trigger(trigger)
      .content(v_flex().w(w).p(5).rounded(9).border_1().border_color(t.border).shadow_lg().bg(t.popover)
        .child(v_flex().id("menu-"+id+(this.sub||"")).h(Math.min(entries.length*30,310)).overflow_y_scroll()
          .children(entries.map(([key,label,checked,child],i)=>h_flex().id(id+i).h(30).px(8).gap(6).rounded(5)
            .items_center().flex_none().cursor_pointer().hover(s=>s.bg(t.hover))
            .on_click((_e,cx)=>{if(!child)this.pop=null;select(key,cx);cx.notify();})
            .child(txt(label,t.foreground,12.5).min_w(0).flex_1())
            .when(!!checked,e=>e.child(glyph("check",13).text_color(t.accent)))
            .when(!!child,e=>e.child(glyph("chevron-right",12).text_color(t.muted)))))));
  }
  trigger(id,icon,text,hint,selected=false) {
    const t=theme();
    return h_flex().id(id).h(28).px(7).gap(5).items_center().rounded(6).cursor_pointer()
      .accessibility_label(hint).hover(s=>s.bg(t.hover)).text_size(12)
      .text_color(selected?t.accent:t.muted).when(selected,e=>e.bg(t.accent+"15")).child(glyph(icon))
      .when(!!text,e=>e.child(text));
  }
  filterMenu(rows) {
    const f=this.filters, names={repo:"Repository",author:"Author",assignee:"Assignee",label:"Label",...(this.pr?{ci:"CI status",type:"Review stage"}:{})};
    const sub=this.sub, count=Object.keys(f).length;
    const options=sub?{
      repo:(this.info?.projects||[]).map(p=>p.key),
      author:rows.map(r=>r.author),label:rows.flatMap(r=>r.labels),assignee:["Unassigned",...rows.flatMap(r=>r.assignees)],
      ci:["Passed","Failed","Pending","Manual","Skipped","No CI"],type:["Ready","Draft"]}:{};
    const entries=sub?[["back","‹  "+names[sub],false,true],["","Any",!f[sub]],...[...new Set(options[sub])].sort().map(k=>[k,k,f[sub]===k])]:
      [...Object.entries(names).map(([k,v])=>[k,v+(f[k]?" · "+f[k]:""),false,true]),...(count?[["clear","Clear filters"]]:[])];
    return this.menu("filters",this.trigger("filter-btn","filter",count?String(count):this.width>540?"Filter":"","Filter",!!count),
      entries,k=>{
        this.resetScroll();
        if(k==="back")this.sub=null;
        else if(k==="clear")this.filters={};
        else if(!sub)this.sub=k;
        else {if(k)f[sub]=k;else delete f[sub];this.sub=null;this.collapsed.clear();}
      },255);
  }
  projectName(v,brief=false) {
    const others=this.info?.projects||[];
    if(others.some(p=>p.key!==v.repo&&p.path===v.path))return v.repo;
    if(brief&&!others.some(p=>p.key!==v.repo&&short(p)===short(v)))return short(v);
    return v.path;
  }
  copyButton(v,t) {
    const done=this.copied?.uid===v.uid;
    return h_flex().id("copy-"+v.uid).size(26).rounded(6).flex_none().items_center().justify_center()
      .cursor_pointer().text_color(done?t.ansi2:t.dim)
      .accessibility_label("Copy link · "+v.path+" "+v.number)
      .hover(s=>s.bg(t.selected).text_color(done?t.ansi2:t.foreground))
      .on_click((_event,cx)=>{
        cx.stop_propagation();
        cx.write_to_clipboard(v.url);
        const stamp=this.copied={uid:v.uid};
        cx.notify();
        cx.timer.after(1400,cx=>{
          if(this.copied===stamp){this.copied=null;cx.notify();}
        });
      }).child(glyph(done?"check":"copy",14));
  }
  row(v,t) {
    const wide=this.width>500;
    return h_flex().id(v.uid).h(62).pl(wide?10:7).pr(5).gap(wide?10:6).flex_none().rounded(7).items_center()
      .cursor_pointer().hover(s=>s.bg(t.hover)).accessibility_label(v.title+" · "+v.repo)
      .on_click(()=>this.open(v))
      .child(div().flex_none().pb(19).child(stateIcon(v,t)))
      .child(v_flex().min_w(0).flex_1().gap(5)
        .child(h_flex().items_center().gap(7)
          .child(txt(v.title,t.foreground,13).font_medium().min_w(0).flex_initial())
          .when(v.draft&&wide,e=>e.child(txt("Draft",t.muted,10.5).rounded(4).bg(t.raised).px(5)))
          .when(v.labels.length>0&&wide,e=>e.child(txt(v.labels[0],t.accent,10.5).max_w(104).px(5).rounded(4).bg(t.accent+"14"))))
        .child(h_flex().gap(8).items_center()
          .when(!this.grouped,e=>e.child(txt(this.projectName(v,true),t.muted,11.5).min_w(0).max_w(this.width*0.3)))
          .child(txt(v.number,t.muted,11.5).flex_none())
          .child(txt(v.author,t.dim,11.5).max_w(this.width*0.25))
          .when(!!v.source&&wide,e=>e.child(txt(v.source+" → "+v.target,t.dim,11).flex_1().min_w(0)))))
      .when(!!v.ci,e=>e.child(ciBadge(v,t,this.width<470)))
      .when(!!v.comments&&wide,e=>e.child(h_flex().gap(4).items_center().text_color(t.dim).text_size(11)
        .child(glyph("comment",13)).child(String(v.comments))))
      .child(txt(relative(v.updated),t.dim,11.5).w(wide?33:26).text_right().flex_none())
      .when(!!v.url,e=>e.child(this.copyButton(v,t)));
  }
  // Each surface owns one scroll handle. Keep the native wheel gesture intact.
  tracking(cx,hover) {
    if(hover!==undefined)this.edge=hover;
    this.until=Date.now()+650;
    if(this.frame)return;
    const measure=cx=>{
      this.frame=null;
      const handle=this.item?this.readerScroll:this.scroll;
      const current=handle.offset().y;
      if(!this.item)this.measureList(current,cx);
      const mark=scrollMark(handle,this.edge);
      const visible=this.edge||Date.now()<this.until;
      const signature=visible?JSON.stringify(mark):"";
      if(signature!==this.mark){
        this.mark=signature;this.thumb.set_props(visible?mark:{});
      }
      if(visible)this.frame=cx.timer.after(this.edge?24:Date.now()+490<this.until?20:85,measure);
    };
    this.frame=cx.timer.after(12,measure);
  }
  track(id,content) {
    return div().id(id+"-wrap").flex_1().min_h(0).relative().overflow_hidden()
      .on_scroll_wheel((_e,cx)=>this.tracking(cx))
      .child(content)
      .child(div().absolute().top(0).bottom(0).right(0).w(9).child(this.thumb))
      .child(div().id(id+"-drag").absolute().top(0).bottom(0).right(0).w(9)
        .on_hover((v,cx)=>this.tracking(cx,v))
        .child(div().size_full().opacity(0).child(Scrollbar.vertical(id).mode("always").absolute().inset_0())));
  }
  measureList(y,cx) {
    if(!this.windowed)return;
    const height=this.scroll.viewport_size().height;
    if(Math.abs(y-this.offset)>320||Math.abs(height-this.viewHeight)>100){
      this.offset=y;this.viewHeight=height;cx.notify();
    }
  }
  resetScroll() {
    this.offset=0;this.scroll.scroll_to_item(0);
  }
  listData(query) {
    const sig=JSON.stringify([query,this.filters,this.order,this.grouped,[...this.collapsed]]);
    if(this.derived?.sig===sig)return this.derived;
    const all=this.rows(),rows=filterRows(all,this.filters,query,this.order);
    const groups=new Map(),lines=[];
    let height=0;
    const add=(value,size)=>{lines.push({...value,top:height});height+=size;};
    if(this.grouped){
      for(const item of rows){
        if(!groups.has(item.repo))groups.set(item.repo,[]);
        groups.get(item.repo).push(item);
      }
      for(const [name,items] of groups){
        const folded=this.collapsed.has(name);
        add({name,items,folded},35);
        if(!folded)for(const item of items)add({item},62);
      }
    }else for(const item of rows)add({item},62);
    return this.derived={sig,all,rows,lines,height};
  }
  listContent(lines,height,t) {
    // Pad the native scroll area with the exact height of the omitted rows.
    // Individual rows retain their own controls (CI, copy, preview).
    const content=[];
    this.windowed=lines.length>60;
    const first=this.windowed?Math.max(0,Math.min(height-this.viewHeight,this.offset)-820):0;
    const last=this.windowed?this.offset+this.viewHeight+820:height;
    for(const {item,top,name,items,folded} of lines) {
      if(top+62<first)continue;
      if(top>last){content.push(div().h(height-top).flex_none());break;}
      if(!content.length&&top)content.push(div().h(top).flex_none());
      if(item){content.push(this.row(item,t));continue;}
      content.push(h_flex().id("project-"+name).h(35).flex_none().gap(7).px(7).items_center()
        .rounded(6).hover(s=>s.bg(t.hover)).cursor_pointer().accessibility_label(name)
        .on_click((_e,cx)=>{if(folded)this.collapsed.delete(name);else this.collapsed.add(name);cx.notify();})
        .child(glyph(folded?"chevron-right":"chevron-down",12).text_color(t.dim))
        .child(glyph("repo",13).text_color(t.muted))
        .child(txt(this.projectName(items[0]),t.muted,12).font_medium().flex_initial().min_w(0))
        .child(txt(items.length,t.dim,11))
        .child(div().flex_1().h(1).bg(t.border)));
    }
    return content;
  }

  loadBody(cx,force=false) {
    const v=this.item, key=JSON.stringify([this.on,v.uid,v.updated]);
    const saved=descriptions.get(key);
    if(saved)this.body=saved.body;
    if(!force&&saved&&Date.now()-saved.time<180000)return;
    if(this.bodyLoading)return;
    this.bodyLoading=true;this.showBodyLoading=false;this.bodyError="";
    this.bodyHint?.cancel();
    const hint=this.bodyHint=this.body===undefined&&cx.sleep?cx.spawn(async cx=>{
      await cx.sleep(150);
      if(this.bodyHint===hint&&this.bodyLoading&&this.body===undefined){
        this.showBodyLoading=true;cx.notify();
      }
    }):null;
    cx.spawn(async cx=>{
      try {
        const source=await description(v,this.kind,this.on);
        const body=source.replace(/<!--[\s\S]*?-->/g,"").replace(/!\[/g,"[").trim();
        this.body=body;
        descriptions.delete(key);
        descriptions.set(key,{body,time:Date.now()});
        if(descriptions.size>48)descriptions.delete(descriptions.keys().next().value);
      } catch {
        this.bodyError=this.body!==undefined?"Couldn’t refresh · showing saved description":"Description unavailable · check connection and access";
      } finally {
        if(this.bodyHint===hint){hint?.cancel();this.bodyHint=null;}
        this.showBodyLoading=false;this.bodyLoading=false;cx.notify();
      }
    });
  }
  moveToPane(cx) {
    const f=focused(),target=f?.pane||panes().find(p=>p.tab===f?.tab&&p.focused)?.pane;
    if(!target){this.moveError="Select a terminal pane first.";cx.notify();return;}
    try {
      const before=new Set(panes().map(p=>p.pane));
      this.moving=true;this.moveError="";
      run("pane.split",{pane:target,direction:"right",mod:"herdr-git-workspace-forge",props:{item:this.item,kind:this.kind,on:this.on}});
      const verify=(cx,n)=>{
        const opened=panes().find(p=>p.tab===f.tab&&p.mod==="herdr-git-workspace-forge"&&!before.has(p.pane));
        if(opened){closeOverlay(this.overlay);return;}
        if(n>0){cx.timer.after(80,cx=>verify(cx,n-1));return;}
        this.moving=false;this.moveError="Couldn’t split this pane. Try expanding the preview.";cx.notify();
      };
      cx.timer.after(50,cx=>verify(cx,10));
    } catch {this.moving=false;this.moveError="Couldn’t split this pane. Try expanding the preview.";}
    cx.notify();
  }
  detail() {
    const t=theme(),v=this.item,overlay=this.overlay,full=this.expanded;
    const narrow=this.width<540,tiny=this.width<375,pad=narrow?15:28;
    const state=v.draft&&v.state==="open"?"Draft":states[v.state]||v.state;
    const meta=[v.author,"Updated "+relative(v.updated)+" ago",v.comments+(v.comments===1?" comment":" comments")].join("   ·   ").replace("now ago","just now");
    const refresh=cx=>{if(!this.bodyLoading){this.loadBody(cx,true);cx.notify();}};
    const header=h_flex().h(50).px(narrow?10:18).gap(6).flex_none().items_center()
      .child(stateIcon(v,t)).child(txt(narrow?v.path:v.repo,t.muted,12.5).flex_1().min_w(0))
      .child(txt(v.number,t.foreground,12.5).font_medium().flex_none())
      .when(!tiny,e=>e.child(div().w(1).h(14).mx(4).bg(t.border)))
      .child(btn("refresh-body","refresh","",this.bodyLoading?"Loading…":"Refresh description",refresh))
      .when(!!overlay,e=>e
        .child(btn("move","pane",narrow?"":"Pane","Move to right pane",cx=>{if(!this.moving)this.moveToPane(cx);}))
        .child(btn("expand",full?"restore":"expand","",full?"Restore":"Expand",cx=>{this.expanded=!this.expanded;cx.notify();}))
        .child(btn("close","x","","Close",()=>closeOverlay(overlay))));
    const body=v_flex().w_full().max_w(1120).min_w(0).flex_none().gap(11).px(pad).pt(20).pb(32)
      .child(div().font_semibold().text_size(narrow?16:19).child(v.title))
      .child(h_flex().gap(8).items_center()
        .child(txt(state,t.accent,12).font_medium().flex_none())
        .when(!!v.ci,e=>e.child(ciBadge(v,t,tiny)))
        .child(txt(meta,t.muted,12).min_w(0).flex_1()))
      .when(!!v.source,e=>e.child(h_flex().gap(6).items_center().text_color(t.muted)
        .child(glyph("git-branch",13)).child(txt(v.source+"  →  "+v.target,t.muted).min_w(0).flex_1())))
      .when(!!v.labels.length,e=>e.child(h_flex().flex_wrap().gap(5).children(v.labels.map(label=>
        txt(label,t.accent,11.5).px(7).py(3).rounded(5).bg(t.accent.slice(0,7)+"16")))))
      .when(!!v.assignees.length,e=>e.child(txt("Assigned to   "+v.assignees.join(", "),t.muted)))
      .child(div().h(1).my(5).bg(t.border))
      .when(!!this.bodyError,e=>e.child(h_flex().gap(6).items_center()
        .child(txt(this.bodyError,t.ansi3).flex_1().min_w(0))
        .child(btn("retry","refresh","Retry","Retry",refresh,true))))
      .when(this.bodyLoading&&this.showBodyLoading&&this.body===undefined,e=>e.child(v_flex().gap(13).pt(6)
        .children([0,1,2,3].map(i=>div().h(10).rounded(5).bg(t.raised).when(i===3,a=>a.w_2_3())))))
      .when(this.body!==undefined,e=>e.child(this.body?TextView.markdown("text-"+v.uid,this.body).raw_html(false).selectable(true).scrollable(false)
        .on_link_click((url,cx)=>{if(/^https?:\/\//i.test(url))cx.open_url(url);else if(/^\/[^/\\]/.test(url))cx.open_url("https://"+v.host+url);})
        :txt("No description provided.",t.dim,13)));
    const card=v_flex().id("request-detail").size_full().min_w(0).min_h(0).overflow_hidden()
      .on_size_change(({width},cx)=>{const w=width/(settings().zoom||1);if(Math.abs(w-this.width)>=0.5){this.width=w;cx.notify();}})
      .bg(overlay?t.popover:t.background).text_color(t.foreground).text_size(14)
      .when(!!overlay,e=>e.rounded(13).border_1().border_color(t.border).shadow_lg()
        .when(!full,a=>a.max_w(960).h_5_6().max_h(820)))
      .child(header).child(rule(t))
      .child(this.track("reader",v_flex().id("reader").absolute().inset_0().items_center().overflow_y_scroll().track_scroll(this.readerScroll).child(body)))
      .child(rule(t))
      .child(h_flex().h(48).px(narrow?10:18).items_center().gap(6).flex_none()
        .child(txt(this.moveError||(this.bodyLoading&&(this.showBodyLoading||this.body!==undefined)?"Updating…":tiny?"":this.on||"Local"),this.moveError?t.ansi3:t.dim,11.5).min_w(0).flex_1())
        .when(!!v.url,e=>e.child(btn("copy","copy",tiny?"":"Copy link","Copy link",cx=>{cx.write_to_clipboard(v.url);notify({title:"Link copied"});}))
          .child(btn("open","link",narrow?"Open":"Open in browser","Open "+v.url,cx=>cx.open_url(v.url),true))));
    if(!overlay)return card;
    return v_flex().id("outside").size_full().items_center().justify_center().on_click(()=>closeOverlay(overlay))
      .child(card.on_click((_e,cx)=>cx.stop_propagation()));
  }

  render(cx) {
    if(this.item)return this.detail();
    if(!checking()&&shown(layout(),this.kind)&&JSON.stringify(location())!==this.key)this.switchLocation(cx);

    const t=theme(),query=this.input.value(),f=this.filters;
    const {all,rows,lines,height}=this.listData(query);
    const info=this.info,wide=this.width>=500,compact=this.width<340,content=this.listContent(lines,height,t);
    const failed=[...this.pages].filter(([,v])=>v.error||v.warning);
    const more=[...this.pages.values()].some(v=>v.cursor);
    if(!rows.length&&(!this.busy||this.showLoading||!!this.error||!!all.length)) {
      const empty=this.error||(this.busy&&!all.length?info?"Loading projects…":"Finding repositories…":
        !info?.count?"No Git repositories found":!info?.projects.length?"No hosted remotes found":
        all.length?"No matches":failed.length?"Some projects could not be loaded":
        "No "+(this.state==="all"?"":states[this.state].toLowerCase()+" ")+(this.pr?"pull requests":"issues"));
      content.push(v_flex().items_center().justify_center().h(164).flex_none().gap(10)
        .child(glyph(this.pr?"prs":"issues",24).text_color(t.dim)).child(txt(empty,t.muted,13))
        .when(!!all.length,e=>e.child(btn("reset",null,"Clear search and filters","Reset",cx=>{this.filters={};this.input.set_value("");cx.notify();})))
        .when(!this.busy&&!all.length&&!failed.length&&!!info?.projects.length&&this.state!=="all",e=>e.child(btn("show-all",null,"Show all","Show all states",cx=>this.changeState("all",cx),true))));
    }
    if(more)content.push(h_flex().h(42).justify_center().items_center().flex_none()
      .child(btn("more","chevron-down",this.busy?"Loading…":"Load more","Next page · filters and sorting apply to loaded items",cx=>{if(!this.busy)this.refresh(cx,false,true);},true)));
    const warnings=failed.map(([k,v])=>k+" · "+(v.error||v.warning)+(v.error&&v.rows.length?" · showing cached items":""));
    if(info?.skipped)warnings.push("Some folders could not be read.");
    if(this.error)warnings.push(this.error);
    const summary=info?[info.count+" Git working directories · "+info.projects.length+" remote projects",
      info.shared?info.shared+" with previously counted remotes":"",
      info.unlinked?info.unlinked+" without a recognized remote":""
    ].filter(Boolean):[];
    content.push(div().h(1).flex_none());this.childCount=content.length;
    const title=this.pr?"Pull requests":"Issues";
    const controls=()=>h_flex().gap(3).items_center()
      .child(this.filterMenu(all))
      .child(this.menu("orders",this.trigger("sort-btn","sort",wide?({updated:"Updated",created:"Newest",oldest:"Oldest",comments:"Comments",title:"Title"})[this.order]:"",orders[this.order]),
        Object.entries(orders).map(([k,v])=>[k,v,k===this.order]),k=>{this.resetScroll();this.order=k;localStorage.setItem(this.kind+".sort",k);}))
      .child(div().w(1).h(14).mx(4).bg(t.border))
      .child(h_flex().gap(1).p(2).bg(t.chrome).rounded(7)
        .children([true,false].map(grouped=>btn(grouped?"groups":"list",grouped?"layers":"list","",grouped?"Group by repository":"List",cx=>{
          this.resetScroll();this.grouped=grouped;localStorage.setItem(this.kind+".view",grouped?"grouped":"list");cx.notify();
        },this.grouped===grouped))));
    const tabs=h_flex().items_center().gap(4).children((this.pr?["open","merged","closed","all"]:["open","closed","all"]).map(k=>
      btn("state-"+k,null,states[k],states[k],cx=>this.changeState(k,cx),this.state===k,24)));
    return v_flex().size_full().id("inbox-"+this.kind).min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .on_size_change(({width},cx)=>{const w=width/(settings().zoom||1);if(Math.abs(w-this.width)>=0.5){this.width=w;cx.notify();}})
      .child(h_flex().h(32).flex_none().px(14).gap(8).items_center().text_size(12.5)
        .child(div().font_medium().child(title))
        .child(txt(String(rows.length)+(more?"+":""),t.muted,11).bg(t.raised).rounded(7).px(6))
        .child(spacer())
        .when(this.width>=560,e=>e.child(tabs))
        .child(btn("refresh","refresh","",this.busy?"Loading…":"Refresh repositories",cx=>{if(!this.busy)this.refresh(cx,true);},false,24)))
      .when(this.width<560,e=>e.child(div().px(12).pt(2).pb(5).flex_none().child(tabs)))
      .child(h_flex().px(12).pt(2).pb(7).items_center().gap(7).flex_none()
        .child(h_flex().h(30).flex_1().min_w(0).px(8).gap(6).items_center().bg(t.input).border_1().border_color(t.border).rounded(7)
          .child(glyph("search",13).text_color(t.muted))
          .child(Input.new(this.input).min_w(0).flex_1().h_full().text_color(t.foreground).text_size(12))
          .when(!!query,e=>e.child(btn("clear","x","","Clear",cx=>{this.input.set_value("");cx.notify();}))))
        .when(!compact,e=>e.child(controls())))
      .when(compact,e=>e.child(h_flex().px(12).pb(7).justify_end().flex_none().child(controls())))
      .when(Object.keys(f).length>0,e=>e.child(h_flex().id("filters-on").overflow_x_scroll().h(33).px(10).gap(5).flex_none()
        .children(Object.entries(f).map(([k,v])=>btn("remove-"+k,"x",v.length>25?"…"+v.slice(-24):v,"Remove "+v,cx=>{delete this.filters[k];this.resetScroll();cx.notify();},true)))))
      .child(rule(t))
      .child(this.track("herdr-git-workspace-forge-rows",v_flex().id("herdr-git-workspace-forge-rows").absolute().inset_0().p(6).overflow_y_scroll().track_scroll(this.scroll).children(content)))
      .when(!!this.showInfo,e=>e.child(v_flex().id("project-info").max_h(130).px(12).py(6).gap(4).overflow_y_scroll().bg(t.chrome)
        .children(summary.map(s=>div().text_color(t.muted).text_size(11.5).child(s)))
        .children(warnings.map(s=>div().text_color(t.ansi3).text_size(11.5).child(s)))
        .when(!!warnings.length&&!this.busy,a=>a.child(btn("retry-projects","refresh","Retry","Retry",cx=>this.refresh(cx,true))))))
      .child(rule(t))
      .child(h_flex().h(32).px(12).flex_none().items_center().gap(7)
        .child(glyph(this.at?.on?"server":"monitor",12).text_color(t.dim))
        .child(txt((this.at?.on||"Local")+" · "+(this.at?.root?.split(/[\\/]/).pop()||""),t.dim,11.5).flex_1().min_w(0))
        .child(h_flex().id("projects-toggle").items_center().gap(5).cursor_pointer().px(4).h(24).rounded(5)
          .accessibility_label("Repository details").hover(s=>s.bg(t.hover))
          .on_click((_e,cx)=>{this.showInfo=!this.showInfo;cx.notify();})
          .when(!!warnings.length,e=>e.child(glyph("alert",13).text_color(t.ansi3)).child(txt(warnings.length,t.ansi3,11)))
          .child(txt(this.busy&&this.showLoading?"Refreshing…":info?(info.count+" repo"+(info.count===1?"":"s")+" · "+info.projects.length+" project"+(info.projects.length===1?"":"s")):"",t.muted,11).id("repo-summary")).child(glyph(this.showInfo?"chevron-down":"chevron-right",11).text_color(t.dim))));
  }
}
