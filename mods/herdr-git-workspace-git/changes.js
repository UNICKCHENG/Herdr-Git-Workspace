import {div} from "gpui-kit";
import {h_flex,v_flex,Input,ScrollHandle} from "gpui-base";
import {theme,checking,window as appWindow,layout,openOverlay,watchFolder,settings} from "herdr";
import {location,findRepo,status,git,patch} from "./git.js";
import {Dialog} from "./dialogs.js";
import {PatchPane,parseDiff} from "./review.js";
import {button,icon,line,label,note,delayedHint,panelWidth,keepRecent} from "./ui.js";

const active=n=>n?.id==="panel"?!n.hidden&&n.children?.[0]?.active==="changes":n?.children?.some(active);
const here=()=>JSON.stringify(location());
const drafts=globalThis[Symbol.for("herdr-git-workspace-git.drafts")]??=new Map();
export class Changes {
  constructor(cx) {
    this.width=panelWidth();this.preview=new PatchPane(undefined,cx);this.listScroll=ScrollHandle.new();
    // Plain status and diff data for recent folders. Native inputs are always rebuilt.
    this.snapshots=new Map();this.stale=false;
    if(checking())return;
    this.tick(cx);
    cx.timer.every(700,cx=>this.tick(cx));
  }
  tick(cx) {
    if(!active(layout())||appWindow()?.visible===false)return;
    const key=here();
    if(this.key!==key) {
      this.leave();
      this.key=key;this.closeForm();this.repo=null;this.error="";
      this.watch?.cancel();this.watch=null;
      this.restore(cx);
      this.refresh(cx);
      cx.notify();
    } else if(!this.loading&&!this.form?.busy&&appWindow()?.active!==false&&Date.now()>=this.due)this.refresh(cx);
  }
  leave() {
    if(!this.form?.s)return;
    const {file,diff}=this.preview;
    keepRecent(this.snapshots,this.key,{repo:this.repo,s:this.form.s,file,diff,staged:this.staged});
  }
  closeForm() {this.form?.dispose();this.form=null;this.draftKey=null;}
  // Show the last known state at once. Writes stay locked until Git confirms it.
  restore(cx) {
    const saved=this.snapshots.get(this.key);
    this.stale=!!saved;
    if(!saved)return;
    this.repo=saved.repo;
    this.openForm(saved.s,cx);
    this.form.s=saved.s;
    if(!saved.file)return;
    this.preview.area.reset();
    this.staged=saved.staged;
    Object.assign(this.preview,{file:saved.file,diff:saved.diff,prefix:saved.staged?"index":"tree"});
  }
  openForm(s,cx) {
    const repo=this.repo,draftKey=JSON.stringify([repo.on,repo.root,s.branch||s.oid]);
    if(this.form&&this.draftKey===draftKey)return;
    this.closeForm();
    this.draftKey=draftKey;this.preview=new PatchPane(this.preview.area);
    const saveDraft=v=>{if(v)drafts.set(draftKey,v);else drafts.delete(draftKey);};
    // Work that outlived its form may only replace a draft nobody has touched since.
    const lateDraft=(before,text)=>{
      if((drafts.get(draftKey)||"")!==before)return;
      if(this.draftKey!==draftKey)saveDraft(text);
      else if(!text)this.form.message.set_value("");
    };
    const form=this.form=new Dialog({mode:"commit",repo,head:s,inline:this,saveDraft,lateDraft},cx);
    form.message.set_value(drafts.get(draftKey)||"");
  }
  refresh(cx,manual=false) {
    const at=location(), token=this.token={},key=this.key;
    this.loading=true;this.manual=manual;this.due=Date.now()+10000;
    if(manual){this.error="";cx.notify();}
    if(!this.form)this.loadingHint=delayedHint(cx,()=>this.token===token && this.loading && !this.form);
    cx.spawn(async cx=>{
      try{
        // A restored folder may belong to another repository by now.
        const repo=this.repo&&!this.stale?this.repo:await findRepo(at);
        if(token!==this.token)return;
        const s=await status(repo);
        if(token!==this.token)return;
        if(key!==here()||this.form?.busy){this.due=0;return;}
        this.repo=repo;this.error="";this.stale=false;
        this.openForm(s,cx);
        this.update(s,cx);
        if(!repo.on&&!this.watch) {
          const wait=this.watch=watchFolder(repo.root);
          wait.then(paths=>{if(this.watch===wait){this.watch=null;if(paths.length)this.due=Date.now()+250;}})
            .catch(()=>{if(this.watch===wait)this.watch=null;});
        }
      }catch(e){
        if(this.token!==token)return;
        const missing=/not a git repository/i.test(String(e));
        this.error=missing?"Open a Git repository to view changes.":String(e);
        if(missing){this.closeForm();this.repo=null;this.snapshots.delete(key);}
        // Keep the last files readable, but lock writes until Git answers again.
        this.stale=!!this.form;
      }finally{if(this.token===token){this.loading=this.manual=false;cx.notify();}}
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
    // Carry line counts over until numstat returns, so they don't blink out.
    // It skips untracked files: only the selected one is counted again, by its diff.
    const old=this.form.s, carried=new Set();
    if(old&&old!==s)for(const keys of [["staged"],["conflicts","changes"]]) {
      const before=new Map(keys.flatMap(k=>old[k]).map(f=>[f.path,f]));
      for(const f of keys.flatMap(k=>s[k])) {
        const last=before.get(f.path);
        if(last?.mark!==f.mark || f.mark==="?"&&!this.selected(f,false))continue;
        f.add??=last.add;f.del??=last.del;
        if(f.mark!=="?")carried.add(f);
      }
    }
    this.form.s=s;
    this.selectVisible(cx,true);
    const groups=[{list:s.staged,staged:true},{list:[...s.conflicts,...s.changes],staged:false}];
    const repo=this.repo;
    const forget=list=>{for(const f of list)if(carried.delete(f))f.add=f.del=undefined;};
    for(const group of groups)if(group.list.length)cx.spawn(async cx=>{
      try {
        const data=await git(repo,["diff","--no-ext-diff","--no-textconv","--numstat","--no-renames","-z",...(group.staged?["--cached"]:[])]);
        if(this.form?.s!==s)return;
        forget(group.list);
        const files=new Map(group.list.map(f=>[f.path,f]));
        for(const row of data.split("\0")) {
          const [add,del,...name]=row.split("\t"),f=files.get(name.join("\t"));
          if(f){f.add=Number(add)||0;f.del=Number(del)||0;}
        }
        cx.notify();
      }catch{
        if(this.form?.s!==s)return;
        forget(group.list);cx.notify();
      }
    });
  }
  selected(f,staged){return this.preview.file?.path===f.path&&this.staged===staged;}
  pick(f,staged,cx,typing=false) {
    this.pendingPreview?.cancel();this.pendingPreview=null;
    const same=this.selected(f,staged);
    if(!same){
      const old=this.preview;
      this.preview=new PatchPane(old.area);
      // Once an error or "Loading diff…" is on screen, don't go back to older content.
      if(!old.error)this.preview.hold=old.diff?old:old.diffHint?.()?null:old.hold;
      this.preview.fresh=true;
      old.hold=null;
    }
    const pane=this.preview;
    pane.file=f;this.staged=staged;pane.prefix=staged?"index":"tree";
    if(!pane.diff)pane.diffHint??=delayedHint(cx,()=>this.preview===pane && !pane.diff && !pane.error);
    const repo=this.repo;
    const load=cx=>cx.spawn(async cx=>{
      if(this.preview!==pane||pane.file!==f)return;
      try {
        const d=parseDiff(await patch(repo,staged,f));
        if(this.preview!==pane||pane.file!==f)return;
        if(pane.fresh){pane.fresh=false;pane.area.reset();}
        pane.error=null;pane.diff=d;pane.hold=null;
        if(f.mark==="?")f.add=d.rows.filter(r=>r.kind==="+").length;
      }catch(e){if(pane.file===f)pane.error=String(e);}
      cx.notify();
    });
    if(typing)this.pendingPreview=cx.timer.after(110,load);else load(cx);
    cx.notify();
  }
  searchBar(t,form,count) {
    const clear=cx=>{form.search.set_value("");form.filterFiles(cx);form.search.focus();};
    return h_flex().id("change-search").mx(10).mt(4).mb(5).h(30).px(8).gap(7).items_center().flex_none()
      .rounded(7).border_1().border_color(form.searching?t.accent:t.border).bg(t.background)
      .on_key_down((e,cx)=>{if(e.key==="escape"&&form.search.value()){cx.stop_propagation();clear(cx);}})
      .child(icon("search",14).text_color(t.muted))
      .child(Input.new(form.search).flex_1().min_w(0).h_full().text_size(12.5).text_color(t.foreground)
        .accessibility_label("Filter files by name or path"))
      .when(!!form.search.value(),e=>e.child(label(count+" / "+form.s.count,t.muted,11).flex_none())
        .child(button("clear-search","","x",clear,{hint:"Clear search",h:22})));
  }
  // Inputs can't be created while rendering, so switch folders right after this frame.
  switchSoon(cx) {
    if(this.switching)return;
    this.switching=true;
    cx.timer.after(0,cx=>{
      this.switching=false;
      // tick() redraws after a switch. If the folder changed back first, only the blank frame needs replacing.
      const back=this.key===here();
      this.tick(cx);
      if(back)cx.notify();
    });
  }
  frame(t,...header) {
    return v_flex().size_full().id("changes-inline").text_size(13).text_color(t.foreground).overflow_hidden()
      .on_size_change(({width,height},cx)=>{
        const zoom=settings().zoom||1,w=width/zoom,h=height/zoom;
        const wider=Math.abs(w-this.width)>=0.5,taller=Math.abs(h-(this.height||0))>=0.5;
        if(wider)this.width=w;
        if(taller)this.height=h;
        // Only the expanded editor is sized from the panel's height.
        if(wider||taller&&this.form?.expanded)cx.notify();
      })
      .child(h_flex().px(14).h(32).items_center().flex_none().gap(7).text_size(12.5).font_medium()
        .child(div().flex_none().child("Changes")).children(header));
  }
  render(cx) {
    // Never draw the previous folder's files or buttons under the new one.
    if(!checking() && this.key!==here()) {
      this.switchSoon(cx);
      return this.frame(theme());
    }
    const t=theme(),form=this.form,s=form?.s,repo=this.repo;
    const groups=s?form.groups():[];
    const count=form?.query?new Set(groups.flatMap(g=>g.items.map(f=>f.path))).size:s?.count;
    const listHeight=groups.reduce((h,g)=>h+32+(form.folded.has(g.key)?0:Math.min(g.items.length,500)*30),0);
    return this.frame(t,
      ...(s?[label(String(s.count),t.muted,11).flex_none().rounded(5).bg(t.raised).px(5).py(1)]:[]),
      div().flex_1().min_w(0),
      ...(s?[h_flex().gap(5).px(6).h(24).rounded(5).items_center().id("branch").min_w(0).max_w(this.width*0.42)
          .tooltip(s.branch||"Detached HEAD")
          .when(!this.stale,el=>el.cursor_pointer().hover(h=>h.bg(t.hover))
            .on_click(()=>openOverlay({mod:"herdr-git-workspace-files",kind:"dialog",width:580,height:500,props:{branchPicker:{...repo,branch:s.branch}}})))
          .child(icon("git-branch",13).text_color(t.accent)).child(label(s.branch||"Detached HEAD",t.muted).min_w(0)).child(icon("chevron-down",12).text_color(t.dim))]:[]),
      button("refresh","","refresh",(this.loading&&(this.manual||!form))||form?.busy?null:cx=>{if(form)form.error="";this.refresh(cx,true);},{hint:"Refresh changes",h:24}))
      .when(!!s?.count,e=>e.child(this.searchBar(t,form,count)))
      .when(!!this.error,e=>e.child(div().p(12).child(note(this.error))))
      .when(!s&&this.loading&&this.loadingHint?.(),e=>e.child(div().p(14).child(label("Reading changes…",t.muted))))
      .when(!!s,e=>e
        .child(v_flex().min_h(0).flex_1()
          .when(!!count,a=>a
            .child(v_flex().flex_1().min_h(32).max_h(Math.min(280,listHeight+6)).px(6).pb(4)
              .child(form.files(t,!!form.busy||this.stale||!!s.conflicts.length,groups)))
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
