import {div} from "gpui-kit";
import {h_flex,v_flex,Input,ScrollHandle} from "gpui-base";
import {theme,checking,window as appWindow,layout,openOverlay,watchFolder,settings} from "herdr";
import {location,findRepo,status,git,patch} from "./git.js";
import {Dialog} from "./dialogs.js";
import {PatchPane,parseDiff} from "./review.js";
import {button,icon,line,label,note,delayedHint} from "./ui.js";

const active=n=>n?.id==="panel"?!n.hidden&&n.children?.[0]?.active==="changes":n?.children?.some(active);
const drafts=globalThis[Symbol.for("herdr-git-workspace-git.drafts")]??=new Map();
export class Changes {
  constructor(cx) {
    this.width=360;this.preview=new PatchPane();this.listScroll=ScrollHandle.new();
    if(checking())return;
    this.tick(cx);
    cx.timer.every(700,cx=>this.tick(cx));
  }
  tick(cx) {
    if(!active(layout())||appWindow()?.visible===false)return;
    const key=JSON.stringify(location());
    if(this.key!==key) {
      this.key=key;this.form=null;this.repo=null;this.error="";
      this.watch?.cancel();this.watch=null;
      this.refresh(cx);
    } else if(!this.loading&&!this.form?.busy&&appWindow()?.active!==false&&Date.now()>=this.due)this.refresh(cx);
  }
  refresh(cx) {
    const here=location(), token=this.token={},key=this.key;
    this.loading=true;this.error="";this.due=Date.now()+10000;
    if(!this.form)this.loadingHint=delayedHint(cx,()=>this.token===token && this.loading && !this.form);
    cx.spawn(async cx=>{
      try{
        const repo=this.repo||await findRepo(here);
        const s=await status(repo);
        if(token!==this.token||key!==JSON.stringify(location())||this.form?.busy)return;
        this.repo=repo;
        const draftKey=JSON.stringify([repo.on,repo.root,s.branch||s.oid]);
        if(!this.form||this.draftKey!==draftKey) {
          this.draftKey=draftKey;this.preview=new PatchPane(this.preview.area);
          const saveDraft=v=>{if(v)drafts.set(draftKey,v);else drafts.delete(draftKey);};
          const form=this.form=new Dialog({mode:"commit",repo,head:s,inline:this,saveDraft},cx);
          form.message.set_value(drafts.get(draftKey)||"");
        }
        this.update(s,cx);
        if(!repo.on&&!this.watch) {
          const wait=this.watch=watchFolder(repo.root);
          wait.then(paths=>{if(this.watch===wait){this.watch=null;if(paths.length)this.due=Date.now()+250;}})
            .catch(()=>{if(this.watch===wait)this.watch=null;});
        }
      }catch(e){if(this.token===token)this.error=/not a git repository/i.test(String(e))?"Open a Git repository to view changes.":String(e);}
      finally{if(this.token===token){this.loading=false;cx.notify();}}
    });
  }
  selectVisible(cx,refresh=false) {
    const all=this.form.groups().flatMap(g=>g.items.map(f=>({f,staged:g.key==="staged"})));
    const choice=all.find(x=>this.selected(x.f,x.staged))||all.find(x=>x.f.path===this.preview.file?.path)||all[0];
    if(choice){
      if(refresh||!this.selected(choice.f,choice.staged))this.pick(choice.f,choice.staged,cx,!refresh);
    }else if(this.preview.file)this.preview=new PatchPane(this.preview.area);
  }
  update(s,cx) {
    this.form.s=s;
    this.selectVisible(cx,true);
    const groups=[{list:s.staged,staged:true},{list:[...s.conflicts,...s.changes],staged:false}];
    const repo=this.repo;
    for(const group of groups)if(group.list.length)cx.spawn(async cx=>{
      try {
        const data=await git(repo,["diff","--no-ext-diff","--no-textconv","--numstat","--no-renames","-z",...(group.staged?["--cached"]:[])]);
        if(this.form?.s!==s)return;
        const files=new Map(group.list.map(f=>[f.path,f]));
        for(const row of data.split("\0")) {
          const [add,del,...name]=row.split("\t"),f=files.get(name.join("\t"));
          if(f){f.add=Number(add)||0;f.del=Number(del)||0;}
        }
        cx.notify();
      }catch{}
    });
  }
  selected(f,staged){return this.preview.file?.path===f.path&&this.staged===staged;}
  pick(f,staged,cx,typing=false) {
    this.pendingPreview?.cancel();this.pendingPreview=null;
    const same=this.selected(f,staged);
    if(!same){
      this.preview.area.reset();
      this.preview=new PatchPane(this.preview.area);
    }
    const pane=this.preview;
    pane.file=f;this.staged=staged;pane.prefix=staged?"index":"tree";
    if(!pane.diff)pane.diffHint=delayedHint(cx,()=>this.preview===pane && pane.file===f && !pane.diff && !pane.error);
    const repo=this.repo;
    const load=cx=>cx.spawn(async cx=>{
      if(this.preview!==pane||pane.file!==f)return;
      try {
        const d=parseDiff(await patch(repo,staged,f));
        if(this.preview!==pane||pane.file!==f)return;
        pane.error=null;pane.diff=d;
        if(f.mark==="?")f.add=d.rows.filter(r=>r.kind==="+").length;
      }catch(e){if(pane.file===f)pane.error=String(e);}
      cx.notify();
    });
    if(typing)this.pendingPreview=cx.timer.after(110,load);else load(cx);
    cx.notify();
  }
  searchBar(t,form,count) {
    const clear=cx=>{form.search.set_value("");form.filterFiles(cx);form.search.focus();};
    return h_flex().id("change-search").mx(10).mb(5).h(30).px(8).gap(7).items_center().flex_none()
      .rounded(7).border_1().border_color(form.searching?t.accent:t.border).bg(t.background)
      .on_key_down((e,cx)=>{if(e.key==="escape"&&form.search.value()){cx.stop_propagation();clear(cx);}})
      .child(icon("search",14).text_color(t.muted))
      .child(Input.new(form.search).flex_1().min_w(0).h_full().text_size(12.5).text_color(t.foreground)
        .accessibility_label("Filter files by name or path"))
      .when(!!form.search.value(),e=>e.child(label(count+" / "+form.s.count,t.muted,11).flex_none())
        .child(button("clear-search","","x",clear,{hint:"Clear search",h:22})));
  }
  render(cx) {
    if(!checking() && this.key!==JSON.stringify(location()))this.tick(cx);
    const t=theme(),form=this.form,s=form?.s,repo=this.repo;
    const groups=s?form.groups():[];
    const count=form?.query?new Set(groups.flatMap(g=>g.items.map(f=>f.path))).size:s?.count;
    const listHeight=groups.reduce((h,g)=>h+32+(form.folded.has(g.key)?0:Math.min(g.items.length,500)*30),0);
    return v_flex().size_full().id("changes-inline").text_size(13).text_color(t.foreground).overflow_hidden()
      .on_size_change(({width,height},cx)=>{
        const zoom=settings().zoom||1;
        this.width=width/zoom;this.height=height/zoom;cx.notify();
      })
      .child(h_flex().pl(12).pr(8).h(42).items_center().flex_none().gap(7)
        .child(div().font_semibold().child("Changes"))
        .when(!!s,e=>e.child(label(String(s.count),t.muted,11).rounded(5).bg(t.raised).px(5).py(1)))
        .child(div().flex_1().min_w(0))
        .when(!!s,e=>e.child(h_flex().gap(5).px(6).h(26).rounded(5).items_center().id("branch").max_w(this.width*0.46).cursor_pointer()
          .hover(el=>el.bg(t.hover)).tooltip(s.branch||"Detached HEAD")
          .on_click(()=>openOverlay({mod:"herdr-git-workspace-files",kind:"dialog",width:580,height:500,props:{branchPicker:{...repo,branch:s.branch}}}))
          .child(icon("git-branch",13).text_color(t.accent)).child(label(s.branch||"Detached HEAD",t.muted).min_w(0)).child(icon("chevron-down",12).text_color(t.dim))))
        .child(button("refresh","","refresh",this.loading||form?.busy?null:cx=>{if(form)form.error="";this.refresh(cx);},{hint:"Refresh changes"})))
      .when(!!s?.count,e=>e.child(this.searchBar(t,form,count)))
      .when(!!this.error,e=>e.child(div().p(12).child(note(this.error))))
      .when(!s&&this.loading&&this.loadingHint?.(),e=>e.child(div().p(14).child(label("Reading changes…",t.muted))))
      .when(!!s,e=>e
        .child(v_flex().min_h(0).flex_1()
          .when(!!count,a=>a
            .child(v_flex().flex_1().min_h(32).max_h(Math.min(280,listHeight+6)).px(6).pb(4)
              .child(form.files(t,!!form.busy||!!s.conflicts.length,groups)))
            .child(line())
            .child(div().flex_1().min_h(0).bg(t.background).child(this.preview.patch(t))))
          .when(!!s.count&&!count,a=>a.child(v_flex().flex_1().gap(7).items_center().justify_center()
            .child(icon("search",20).text_color(t.dim)).child(label("No matching files",t.muted,13))))
          .when(!s.count,a=>a.child(v_flex().flex_1().gap(10).items_center().justify_center()
            .child(icon("circle-check",24).text_color(t.ansi2))
            .child(label("Working tree clean",t.muted,13)).child(label(repo.root.split("/").pop(),t.dim)))))
        .child(div().h(10).flex_none()).child(form.compose()));
  }
}
