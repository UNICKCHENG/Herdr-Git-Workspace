import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, theme, checking, window as appWindow, openOverlay, nextCommand, layout, notify } from "herdr";
import { location, findRepo, history, status } from "./git.js";
import { icon, label, gap, line, button, scroll, note, graph, lanes, age, delayedHint } from "./ui.js";
import { Review } from "./review.js";
import { Changes } from "./changes.js";
import { Dialog, revision } from "./dialogs.js";

const shown = n => n?.id==="panel" ? !n.hidden && n.children?.[0]?.active==="git" : n?.children?.some(shown);
const key = () => JSON.stringify(location());

export default class Git extends View {
  init(_,cx) {
    if(props()?.role==="changes"){this.dialog=new Changes(cx);return;}
    if(props()?.mode) { this.dialog=props().mode==="detail"?new Review(props(),cx):new Dialog(props(),cx); return; }
    this.all=true;
    this.width=360;
    this.rows=[];
    this.cache=new Map();this.limit=60;
    if(checking()) return;
    this.tick(cx);
    cx.timer.every(1000,cx=>this.tick(cx));
    cx.spawn(async cx=>{
      for (;;) {
        const name=await nextCommand();
        if(!this.s || this.key!==key() || !shown(layout())) continue;
        if(["pull","push"].includes(name)) this.open(name);
        if(name==="detail" && this.rows.length) this.open("detail",{item:this.rows[0]});
        if(name==="refresh") this.load(cx);
      }
    });
  }

  tick(cx) {
    if(!shown(layout()) || appWindow()?.visible===false) return;
    if(this.key!==key() || this.version!==revision() || this.branchEvent!==globalThis[Symbol.for("herdr-git-workspace-files.last-switch")] || (!this.loading && appWindow()?.active!==false && Date.now()>=this.next)) this.load(cx);
  }
  load(cx) {
    const at=location(), next=key();
    if(next!==this.key) {
      this.cache.clear();this.key=next; this.s=null; this.repo=null; this.rows=[]; this.limit=60;
    }
    const token={}; this.token=token;
    this.loading=true; this.error=null; this.version=revision();this.branchEvent=globalThis[Symbol.for("herdr-git-workspace-files.last-switch")];
    if(!this.rows.length)this.loadingHint=delayedHint(cx,()=>this.token===token && this.loading);
    const all=this.all,n=this.limit;
    cx.spawn(async cx=>{
      try {
        const repo=await findRepo(at);
        const s=await status(repo);
        if(token!==this.token) return;
        const rows=await history(repo,s,all,n+1);
        if(token!==this.token || next!==key()) return;
        this.repo=repo; this.s=s; this.more=rows.length>n; this.rows=rows.slice(0,n);
        this.graphs=lanes(this.rows);
        this.span=this.graphs.reduce((w,g)=>Math.max(w,g.width),1);
        this.cache.set(all,{rows:this.rows,graphs:this.graphs,span:this.span,more:this.more,limit:n});
      } catch(e) {
        if(token===this.token) {
          this.error=/not a git repository/i.test(String(e))?"Open a Git repository to view its history.":String(e);
          this.s=null; this.rows=[];
        }
      } finally {
        if(token===this.token) { this.loading=false; this.next=Date.now()+20000; cx.notify(); }
      }
    });
    cx.notify();
  }

  open(mode,extra={}) {
    if(this.key!==key() || !this.s) return;
    const [width,height]=mode==="detail"?[1060,680]:[490,265];
    openOverlay({mod:"herdr-git-workspace-git",kind:"dialog",width,height,props:{mode,repo:this.repo,head:{
      branch:this.s.branch,oid:this.s.oid,upstream:this.s.upstream},...extra}});
  }

  row(item,i,t) {
    const head=item.id===this.s.oid, wide=this.width>=610, height=wide?36:48;
    const badges=item.refs.split(", ").filter(r=>r && r!=="HEAD" && !r.endsWith("/HEAD")).map(r=>r.replace(/^HEAD -> /,""));
    const names=badges.filter(b=>!b.startsWith("origin/")||!badges.includes(b.slice(7)));
    const badge=names[0]+(names.length>1?" +"+(names.length-1):"");
    const tone=head?t.accent:t.ansi5;
    const title=()=>label(item.title||"(no subject)",t.foreground,12.8).flex_1().min_w(0).when(head,e=>e.font_medium());
    const tag=()=>label(badge,tone,11).max_w(wide?Math.min(195,this.width*0.21):104).bg(tone+"18").px(5).rounded(4);
    const hash=()=>div().id("sha-"+item.id).text_size(11).font_family("Menlo").text_color(t.dim)
      .px(4).py(2).rounded(4).flex_none().hover(s=>s.bg(t.selected).text_color(t.foreground))
      .tooltip("Copy commit hash").on_click((_e,cx)=>{cx.stop_propagation();cx.write_to_clipboard(item.id);notify({title:"Commit hash copied"});})
      .child(item.id.slice(0,7));
    const time=()=>label(age(item.time),t.muted,11).text_right().flex_none();
    return h_flex().id("log-"+item.id).h(height).px(8).gap(9).flex_none().items_center().rounded(6)
      .cursor_pointer().hover(s=>s.bg(t.hover)).tooltip([item.title,item.refs,item.author].filter(Boolean).join("\n"))
      .on_click(()=>this.open("detail",{item}))
      .child(graph(this.graphs[i],this.span,Math.min(156,this.width*0.25),head,t,height))
      .when(wide,el=>el.when(names.length>0,e=>e.child(tag())).child(title())
        .child(label(item.author,t.muted,11.5).w(this.width>760?100:72).flex_none())
        .child(hash()).child(time().w(65)))
      .when(!wide,el=>el.child(v_flex().flex_1().min_w(0).gap(3)
        .child(h_flex().items_center().gap(8).child(title()).child(time()))
        .child(h_flex().items_center().gap(7).when(names.length>0,e=>e.child(tag()))
          .child(label(item.author,t.muted,11.5).flex_1().min_w(0)).child(hash()))));
  }
  render(cx) {
    if(this.dialog) return this.dialog.render(cx);
    if(!checking() && this.key!==key() && shown(layout())) this.load(cx);
    const t=theme(),s=this.s,repo=this.repo, small=this.width<455;
    const showProgress=this.loading && !this.rows.length && this.loadingHint?.();
    const scope=(id,text,all)=>button(id,text,null,cx=>{
      if(this.all!==all) {this.all=all; Object.assign(this,this.cache.get(all)??{limit:60});this.load(cx);}
    },{selected:this.all===all,h:24});
    const sync=(push)=>{
      const count=(push?s.ahead:s.behind), name=push?"Push":"Pull";
      return button(name,(small?"":name)+(count?(small?"":" ")+count:""),push?"up":"down",
        s.branch && s.oid?()=>this.open(name.toLowerCase()):null,
        {hint:!s.branch?"Detached HEAD":!s.upstream?(push?"Publish branch":"Pull from a remote"):name+" · "+s.upstream});
    };
    return v_flex().id("git-log").size_full().min_h(0).text_color(t.foreground).text_size(13).overflow_hidden()
      .on_size_change(({width},cx)=>{if(width!==this.width){this.width=width;cx.notify();}})
      .child(h_flex().flex_none().h(48).px(11).gap(4).items_center()
        .when(!!s,el=>el
          .child(h_flex().id("git-branch").flex_1().min_w(0).h(28).px(5).gap(6).items_center().rounded(6)
            .cursor_pointer().hover(s=>s.bg(t.hover)).tooltip((repo.on||"Local")+" · "+repo.root+"\n"+(s.branch||"Detached HEAD"))
            .on_click(()=>openOverlay({mod:"herdr-git-workspace-files",kind:"dialog",width:580,height:500,props:{branchPicker:{...repo,branch:s.branch}}}))
            .child(icon("git-branch").text_color(t.accent)).child(label(s.branch||"Detached HEAD",t.foreground,12.5).min_w(0).flex_initial())
            .child(icon("chevron-down",12).text_color(t.dim)))
          .child(sync(false)).child(sync(true)))
        .when(!s,el=>el.child(div().flex_1().pl(5).font_medium().child("Git")))
        .child(button("refresh","",showProgress&&!s?"spinner":"refresh",cx=>{if(!this.loading)this.load(cx);},{hint:"Refresh"})))
      .child(line())
      .when(!!s,el=>el.child(h_flex().flex_none().h(42).px(12).gap(4).items_center()
        .when(!small,e=>e.child(div().font_medium().pr(8).child("History")))
        .child(h_flex().p(2).rounded(7).bg(t.chrome).items_center().child(scope("all","All branches",true)).child(scope("current","Current",false)))
        .child(gap()).child(label(repo.root.split("/").pop(),t.dim,11.5).min_w(0).max_w(this.width*0.36))))
      .when(!!this.error,el=>el.child(div().p(14).child(note(this.error,false))))
      .when(!this.rows.length && !this.error && (showProgress || (!this.loading && !!s)),el=>el.child(div().p(16).text_color(t.muted).child(showProgress?"Loading history…":"No commits yet")))
      .when(this.rows.length>0,el=>el.child(div().flex_1().min_h(0).px(6)
        .child(v_flex().size_full().child(scroll("commits-"+this.key+this.all,[
          ...this.rows.map((item,i)=>this.row(item,i,t)),
          ...(this.more?[button("more",this.loading?"Loading…":"Load more",null,this.loading?null:cx=>{this.limit+=60;this.load(cx);},{h:36})]:[])
        ])))))
      .when(!!s,el=>el.child(line()).child(h_flex().flex_none().h(30).gap(6).px(12).items_center()
        .child(icon(repo.on?"server":"monitor",12).text_color(t.dim))
        .child(label(repo.on||"Local",t.muted,11.5).flex_1().min_w(0))
        .child(label(s.upstream||"No upstream",t.dim,11).max_w(this.width*0.54))));
  }
}
