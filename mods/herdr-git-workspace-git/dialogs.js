import { div } from "gpui-kit";
import { v_flex, h_flex, Popover, InputState, Input, Editor, EditorState } from "gpui-base";
import { theme, openOverlay, checking, notify, machines } from "herdr";
import { status, sameHead, stage, commit, sync, target, patch, guard, historyStyle } from "./git.js";
import { installed, models, generate } from "./agents.js";
import { icon, label, gap, line, button, scroll, note, box, close } from "./ui.js";

const version=Symbol.for("herdr-git-workspace-git.revision");
export const revision=()=>globalThis[version]||0;
const changed=()=>{globalThis[version]=revision()+1;};
const title=repo=>(repo.on||"Local")+" · "+repo.root.split("/").pop();
const modelKey=(on,a)=>"git-model-"+JSON.stringify([on,a?.key]);
const styles=[
  {name:"Git history",value:"history",
    hint:"Match the language, prefixes and capitalization\nof up to 12 recent non-merge commits."},
  {name:"Conventional Commits",value:"conventional",
    hint:"Use a type, optional scope and short description.\nFor example, fix(ui): keep the title visible"},
];

// This selection routes agent discovery and generation only. Git always uses repo.on.
function generationHosts(repo) {
  const names=new Set([repo.on,null]);
  if(repo.on)for(const m of machines()) {
    if(m.name && m.layout==="ready")names.add(m.name);
  }
  return [...names].map(value=>({name:value||"Local",value}));
}

export class Dialog {
  constructor(p,cx) {
    this.p=p; this.repo=p.repo; this.mode=p.mode;
    this.busy=""; this.error=""; this.loading=true;
    this.on=this.repo.on;
    this.agents=[];this.models=[];
    if(this.mode==="commit") {
      this.query="";this.folded=new Set();
      this.search=InputState.new({placeholder:"Filter files by name or path"});
      this.search.on("change",(_e,cx)=>this.filterFiles(cx));
      this.search.on("focus",(_e,cx)=>{this.searching=true;cx.notify();});
      this.search.on("blur",(_e,cx)=>{this.searching=false;cx.notify();});
      this.styleKey="git-style-"+JSON.stringify([this.repo.on,this.repo.root]);
      this.style=localStorage.getItem(this.styleKey)==="conventional"?"conventional":"history";
      this.message=EditorState.new({soft_wrap:true,line_numbers:false,folding:false,font_size:13});
      this.message.on("change",(_e,cx)=>{p.saveDraft?.(this.message.value());cx.notify();});
      this.message.on("focus",(_e,cx)=>{this.typing=true;this.expanded=true;cx.notify();});
      this.message.on("blur",(_e,cx)=>{this.typing=false;cx.notify();});
      this.model=InputState.new({placeholder:"Model"});
      this.model.on("change",(_e,cx)=>{this.rememberModel();cx.notify();});
    }
    if(checking()) return;
    if(this.mode==="commit") {
      const pref=localStorage.getItem("git-source-"+this.repo.on);
      this.discover(pref==="local"?null:pref?.startsWith("host:")?pref.slice(5):this.repo.on,cx);
    }
    if(!p.inline)this.load(cx);else this.loading=false;
  }
  // The panel moved to another folder or branch. Git work already started may
  // finish, but it must not touch the form that replaced this one.
  dispose() {this.closed=true;this.check=this.agent=null;}
  load(cx) {
    this.loading=true; this.error="";
    cx.spawn(async cx=>{
      try {
        const p=this.p, r=this.repo;
        if(this.mode==="patch") {
          const text=await patch(r,p.staged,p.file);
          this.editor=EditorState.new({language:"diff",readonly:true,value:text.length>450000?text.slice(0,450000)+"\n… truncated":text||"No text changes."});
        } else {
          const s=await status(r);
          if(!sameHead(s,p.head)) throw new Error("The branch changed. Reopen this dialog.");
          if(this.mode!=="commit") this.dest=await target(r,s);
          this.s=s;
        }
      } catch(e) {this.error=String(e);}
      finally {this.loading=false;cx.notify();}
    });
  }
  rememberModel() {
    if(!this.agent)return;
    const key=modelKey(this.on,this.agent), value=this.model.value().trim();
    if(localStorage.getItem(key)!==value)localStorage.setItem(key,value);
    if(value&&!this.models.includes(value))this.models=[value,...this.models.filter(m=>this.modelList?.includes(m))];
  }
  discover(on,cx) {
    this.on=on;this.agent=null;this.agents=[];this.models=[];
    this.finding=false;this.model.set_value("");this.discovering=true;this.agentNote="";
    const id={};this.check=id;
    cx.spawn(async cx=>{
      try {
        const agents=await installed(on);
        if(this.check!==id)return;
        this.agents=agents;
        const saved=localStorage.getItem("git-agent-"+on);
        const a=saved?agents.find(a=>a.key===saved):(agents.find(a=>a.key==="codex")??agents[0]);
        if(a) this.setAgent(a,cx);
        else this.agentNote=agents.length?"Your saved agent is unavailable here. Select another agent.":"No supported CLI found here. Try another machine or enter a message.";
      } catch(e) {if(this.check===id)this.agentNote="Could not check agents here. Try another machine.";}
      finally {if(this.check===id){this.discovering=false;cx.notify();}}
    });
  }
  setAgent(a,cx) {
    this.agent=a;this.agentNote="";this.modelList=[];
    localStorage.setItem("git-agent-"+this.on,a.key);
    const on=this.on, key=modelKey(on,a);
    this.model.set_value(localStorage.getItem(key)||"");
    this.models=[];this.finding=true;
    cx.spawn(async cx=>{
      let list=[];
      try { list=await models(on,a.key); } catch {}
      if(this.agent===a && this.on===on) {
        this.modelList=list;this.models=[...new Set([localStorage.getItem(key),...list].filter(Boolean))];
        this.finding=false;cx.notify();
      }
    });
  }

  run(action,cx,file) {
    if(this.closed||this.loading||this.busy||!this.s||this.p.inline?.stale)return;
    const s=this.s,r=this.repo;
    this.error="";this.busy=action;this.menu=null;
    if(action==="Generate")this.phase="Reading staged changes…";
    cx.notify();
    cx.spawn(async cx=>{
      try {
        if(action==="Stage"||action==="Unstage") {
          await stage(r,s,action==="Unstage",Array.isArray(file)?file:file?.path);
          changed();
          if(this.closed){this.p.inline.due=0;return;}
          const next=await status(r);
          if(this.closed)return;
          if(this.p.inline)this.p.inline.update(next,cx);else this.s=next;
        } else if(action==="Generate") {
          const before=this.message.value(),model=this.model.value().trim(),a=this.agent,on=this.on;
          await guard(r,s,true);
          const diff=await patch(r,true);
          const hints=this.style==="history" && s.oid?await historyStyle(r,s.oid).catch(()=>""):"";
          await guard(r,s,true);
          localStorage.setItem(modelKey(on,a),model);
          this.phase="Writing with "+a.name+"…";cx.notify();
          const text=await generate(on,a,model,diff,this.style,hints);
          this.phase="Checking staged changes…";cx.notify();
          await guard(r,s,true);
          if(this.closed){this.p.lateDraft?.(before,text);return;}
          if(before!==this.message.value()) throw new Error("Your edits were kept. Generate again to replace them.");
          this.message.set_value(text);
          this.message.set_selected_range({start:0,end:0});
          this.expanded=true;
          this.message.focus();
        } else {
          const message=this.message?.value();
          if(action==="Commit") await commit(r,s,message);
          else await sync(r,s,this.dest,action==="Push");
          changed();
          notify({title:action+" complete",body:title(r)+" · "+(s.branch||"Detached HEAD"),level:"success"});
          if(this.closed) {
            this.p.lateDraft?.(message,"");
            this.p.inline.due=0;
          } else if(this.p.inline) {
            this.message.set_value("");
            this.p.inline.refresh(cx);
          } else close();
        }
      } catch(e) {this.error=String(e);}
      finally {this.phase="";this.busy="";if(!this.closed)cx.notify();}
    });
  }

  render() {
    if(this.mode==="patch")return this.preview();
    if(this.mode==="commit")return this.compose();
    return this.transfer();
  }

  preview() {
    const p=this.p,t=theme();
    return box("patch",p.staged?"Staged diff":"Working tree",title(this.repo))
      .child(label(p.file.path,t.foreground,13).font_medium())
      .when(!!this.error,e=>e.child(note(this.error)))
      .when(this.loading,e=>e.child(note("Loading diff…",false)))
      .when(!!this.editor,e=>e.child(div().min_h(0).flex_1().bg(t.background).rounded(7).p(8)
        .child(Editor.new(this.editor).size_full().text_size(12))));
  }

  transfer() {
    const t=theme(), push=this.mode==="push", d=this.dest,s=this.s;
    const action=push?"Push":"Pull",publish=push&&d?.publish;
    const warning=!s?"":s.conflicts.length?"Resolve conflicts first.":!push&&s.count?"Commit or stash your changes before pulling.":"";
    const name=d?d.remote+"/"+d.branch:"";
    return box("transfer",publish?"Publish branch":action,title(this.repo))
      .when(!!d,e=>e.child(h_flex().p(12).gap(10).rounded(8).bg(t.background).items_center()
        .child(icon("git-branch").text_color(t.accent))
        .child(label(push?s.branch:name,t.foreground).flex_1().tooltip(push?s.branch:name))
        .child(label("→",t.muted,15))
        .child(label(push?name:s.branch,t.foreground).flex_1().text_right().tooltip(push?name:s.branch))))
      .when(!!d?.publish&&d.names.length>1,e=>e.child(h_flex().id("remotes").overflow_x_scroll().gap(5).children(d.names.map(n=>
        button("remote-"+n,n,null,cx=>{d.remote=n;cx.notify();},{selected:n===d.remote})))))
      .when(!!s,e=>e.child(note(warning||(publish?"Create the upstream and track this branch.":push?
        "Push commits to the tracking branch. No force push.":d.publish?"No upstream set. Fast-forward from the same branch name on this remote.":"Fast-forward only. Diverged branches will be left unchanged."),!!warning)))
      .when(!!this.error,e=>e.child(note(this.error)))
      .when(this.loading,e=>e.child(note("Reading tracking branch…",false)))
      .child(gap()).child(h_flex().gap(8).justify_end()
        .child(button("cancel","Cancel",null,this.busy?null:close))
        .child(button("run",this.busy?"Working…":publish?"Publish":action,push?"up":"down",
          s&&!warning&&!this.busy?cx=>this.run(action,cx):null,{fill:true,h:31})));
  }

  filterFiles(cx) {
    const query=this.search.value().trim().toLowerCase();
    if(query!==this.query) {
      this.query=query;
      this.folded.clear();
      const inline=this.p.inline;
      if(this.s&&inline?.form===this) {
        inline.listScroll.scroll_to_item(0);
        inline.selectVisible(cx);
      }
    }
    cx.notify();
  }
  groups() {
    const result=[];
    for(const [key,title,action] of [["conflicts","Conflicts",null],["staged","Staged","Unstage"],["changes","Unstaged","Stage"]]){
      const files=this.s[key];
      const items=this.query?files.filter(f=>f.path.toLowerCase().includes(this.query)):files;
      if(items.length)result.push({key,title,action,items});
    }
    return result;
  }
  files(t,locked,groups) {
    const rows=[],inline=this.p.inline;
    for(const {key,title,action,items} of groups){
      const staged=key==="staged",folded=this.folded.has(key);
      const filtered=!!this.query;
      const bulk=action+(filtered?" matches":" all");
      rows.push(h_flex().h(32).px(3).items_center().flex_none().gap(6)
        .child(h_flex().id("group-"+key).flex_1().min_w(0).h(26).px(3).gap(6).rounded(5).items_center()
          .cursor_pointer().hover(e=>e.bg(t.hover)).accessibility_label((folded?"Expand ":"Collapse ")+title)
          .on_click((_e,cx)=>{if(folded)this.folded.delete(key);else this.folded.add(key);cx.notify();})
          .child(icon(folded?"chevron-right":"chevron-down",13).text_color(t.muted))
          .child(label(title,t.foreground,12).font_medium()).child(label(String(items.length),t.muted,11)))
        .when(!!action,el=>el.child(button("all-"+action,bulk,null,locked?null:
          cx=>this.run(action,cx,filtered?items.map(f=>f.path):undefined),{h:24}).text_size(11.5))));
      if(folded)continue;
      for(const f of items.slice(0,500)) {
        const name=f.path.split("/").pop(), folder=f.path.slice(0,-name.length-1);
        const selected=inline?.selected(f,staged);
        rows.push(h_flex().id(title+f.path).flex_none().h(30).pl(7).pr(3).gap(6).rounded(6).items_center()
          .when(selected,e=>e.bg(t.selected)).when(!selected,e=>e.hover(s=>s.bg(t.hover)))
          .child(h_flex().id("review-"+title+f.path).h_full().items_center().gap(7).flex_1().min_w(0).cursor_pointer().tooltip(f.path)
            .on_click((_e,cx)=>this.p.inline?this.p.inline.pick(f,staged,cx):openOverlay({mod:"herdr-git-workspace-git",kind:"dialog",width:780,height:600,
              props:{mode:"patch",repo:this.repo,file:f,staged}}))
            .child(label(f.mark,t[["?","A"].includes(f.mark)?"ansi2":["D","U"].includes(f.mark)?"ansi1":"blocked"],11).font_semibold().w(13).flex_none().text_center())
            .child(label(name,t.foreground,12.5).min_w(0).flex_initial().when(selected,e=>e.font_medium()))
            .when(!!folder&&inline?.width>=345,e=>e.child(label(folder,t.dim,11.5).min_w(0).flex_1())))
          .when(!!f.add,e=>e.child(label("+"+f.add,t.ansi2,11)))
          .when(!!f.del,e=>e.child(label("−"+f.del,t.ansi1,11)))
          .when(!!action,e=>e.child(button(action+f.path,"",staged?"minus":"plus",locked?null:cx=>this.run(action,cx,f),{hint:action+" "+f.path,h:23}))));
      }
      if(items.length>500)rows.push(note("Showing 500 files. Bulk actions apply to the entire group.",false));
    }
    return scroll("commit-files",rows,inline?.listScroll);
  }

  picker(t,what,trigger,enabled) {
    if(!enabled) return trigger;
    const host=what==="Machine",agent=what==="Agent",style=what==="Message style";
    const items=style?styles:host?generationHosts(this.repo):
      agent?this.agents.map(a=>({name:a.name,value:a})):
      ["",...this.models].map(m=>({name:m||"Agent default",value:m}));
    const value=style?this.style:host?this.on:agent?this.agent:this.model.value().trim();
    const opened=this.menu===what;
    const content=v_flex().id("options-"+what).w(what==="Model"?266:style?222:196).p(5).gap(2)
      .rounded(9).bg(t.popover).border_1().border_color(t.border).shadow_lg().text_size(12.5)
      .child(label(what==="Model"?"Model · or type an ID":what,t.muted,11.5).px(8).py(4))
      .child(v_flex().id("choices-"+what).h(Math.min(items.length*30,210)).overflow_y_scrollbar()
        .children(items.map((item,i)=>h_flex().id(what+i).h(30).flex_none().px(8).gap(8).items_center().rounded(5)
          .when(style,e=>e.tooltip(item.hint))
          .cursor_pointer().hover(s=>s.bg(t.hover)).on_click((_e,cx)=>{
            this.menu=null;
            if(style) {
              this.style=item.value;
              localStorage.setItem(this.styleKey,this.style);
            } else if(host) {
              const source=item.value===this.repo.on?"server":item.value?"host:"+item.value:"local";
              localStorage.setItem("git-source-"+this.repo.on,source);
              this.discover(item.value,cx);
            } else if(agent) {
              this.setAgent(item.value,cx);
            } else {
              this.model.set_value(item.value);
              this.rememberModel();
            }
            cx.notify();
          })
          .child(label(item.name,t.foreground,12.5).flex_1().min_w(0))
          .when(item.value===value,e=>e.child(icon("check").text_color(t.accent))))));
    return Popover.new("select-"+what).anchor(what==="Model"?"bottom_right":"bottom_left").open(opened)
      .on_open_change((open,cx)=>{if(open||this.menu===what)this.menu=open?what:null;cx.notify();})
      .trigger(trigger).content(content);
  }

  selector(t,id,text,glyph,width,enabled=true) {
    const show=enabled&&!this.busy;
    const trigger=h_flex().id(id).w(width).h(26).px(6).gap(5).rounded(5).items_center().tooltip(id+" · "+text)
      .when(show,el=>el.cursor_pointer().hover(s=>s.bg(t.hover)).active(s=>s.bg(t.selected)))
      .when(this.menu===id,el=>el.bg(t.selected))
      .when(!!glyph,el=>el.child(icon(glyph,14).text_color(t.muted)))
      .child(label(text,t.foreground,12).flex_1().min_w(0))
      .when(enabled,el=>el.child(icon("chevron-down",12).text_color(t.muted)));
    return this.picker(t,id,trigger,show);
  }

  generateButton(t,ready,buttonWidth) {
    const active=!!ready&&!!this.agent, busy=this.busy==="Generate";
    const hint="Generate from all staged files on "+(this.repo.on||"Local")+
      ". Send up to 12,000 characters"+(this.style==="history"?" and style hints":"")+" to "+(this.agent?.name||"the agent")+" on "+(this.on||"Local")+".";
    return h_flex().id(busy?"generating":"generate").w(buttonWidth).h(27).flex_none()
      .rounded(6).gap(5).items_center().justify_center().font_medium()
      .accessibility_label(busy?this.phase:"Generate commit message").tooltip(busy?this.phase:hint)
      .text_color(active||busy?t.accent:t.dim).bg(active||busy?t.accent+"18":t.raised)
      .when(active,e=>e.cursor_pointer().hover(s=>s.bg(t.accent+"29")).active(s=>s.opacity(0.72))
        .on_click((_e,cx)=>this.run("Generate",cx)))
      .child(busy?icon("spinner",15).spin(850):icon("magic",16))
      .when(buttonWidth>28,e=>e.child(div().text_size(12).child(busy?"Generating":"Generate")));
  }

  agentBar(t,width,ready,machine) {
    const buttonWidth=width<300?28:104;
    const available=width-buttonWidth-32;
    const agentWidth=Math.min(134,Math.round(available*(machine?0.30:0.44)));
    const agent=this.discovering?"Checking…":this.agent?.name||"Agent";
    const model=div().id("model-arrow").size(22).flex().items_center().justify_center().rounded(5)
      .tooltip("Choose a model or type its ID")
      .when(!!this.agent&&!this.busy,e=>e.cursor_pointer().hover(s=>s.bg(t.hover)))
      .child(this.finding?icon("spinner",13).spin(850):icon("chevron-down",12).text_color(t.muted));
    return h_flex().id("agent-bar").h(39).flex_none().items_center().px(5).gap(3)
      .when(!!machine,e=>e.child(machine))
      .child(this.selector(t,"Agent",agent,agentWidth<104?null:"terminal",agentWidth,!!this.agents.length))
      .child(div().w(1).h(14).flex_none().bg(t.border))
      .child(h_flex().flex_1().min_w(0).h(26).items_center().pl(6).pr(1).gap(2)
        .child(div().id("model-field").flex_1().min_w(0).h_full()
          .tooltip(this.model.value().trim()||"Use the agent’s default model")
          .child(Input.new(this.model).size_full().text_size(12).text_color(t.foreground)))
        .child(this.picker(t,"Model",model,this.agent&&!this.busy)))
      .child(this.generateButton(t,ready,buttonWidth));
  }

  compose() {
    const t=theme(),s=this.s,conflicts=!!s?.conflicts.length;
    const ready=!!s?.staged.length&&!this.busy&&!this.loading&&!this.p.inline?.stale&&!conflicts;
    const {width=600,height=640}=this.p.inline||{};
    const generating=this.busy==="Generate", expanded=!!this.expanded;
    const editorHeight=expanded?Math.max(86,Math.min(244,Math.round(height*0.33),height-342)):64;
    const style=styles.find(item=>item.value===this.style);
    // Move the SSH selector up on narrow panels to keep the model field usable.
    const machineAbove=!!this.repo.on&&width<480;
    const machineWidth=Math.min(150,Math.round(width*(machineAbove?0.37:0.24)));
    const machine=this.repo.on?this.selector(t,"Machine",this.on||"Local",
      machineWidth<115?null:this.on?"server":"monitor",machineWidth):null;
    const styleRoom=width-64-(machineAbove?machineWidth:0);
    const short=this.style==="conventional"&&styleRoom<192;
    const styleWidth=Math.min(short?140:this.style==="history"?122:192,styleRoom);
    const staged=s?.staged||[];
    const status=generating?this.phase:conflicts?"Resolve conflicts":staged.length?
      staged.length+(this.query?" staged total":" staged"):"No staged files";
    const totals=staged.reduce((a,f)=>[a[0]+(f.add||0),a[1]+(f.del||0)],[0,0]);
    return v_flex().id("commit-composer").gap(8).flex_none().px(10).pb(10)
      .when(Boolean(this.agentNote),el=>el.child(note(this.agentNote,false)))
      .child(v_flex().flex_none().rounded(9).bg(t.background).border_1().border_color(this.typing||generating?t.accent:t.input)
        .child(h_flex().id("message-actions").h(36).flex_none().items_center().px(5).gap(2)
          .child(this.selector(t,"Message style",short?"Conventional":style.name,
            styleWidth<116?null:this.style==="history"?"clock":"commit",styleWidth))
          .child(gap())
          .when(machineAbove,e=>e.child(machine))
          .child(button("message-size","",expanded?"restore":"expand",cx=>{
            this.expanded=!expanded;
            if(expanded)this.message.blur();else this.message.focus();
            cx.notify();
          },{hint:expanded?"Collapse commit message":"Expand commit message",h:26})))
        .child(div().id("message-viewport").relative().flex_none().min_w(0).mx(10).mt(3).mb(7)
          .h(editorHeight).transition("height",{duration:180,easing:"ease-out"}).overflow_hidden()
          .child(Editor.new(this.message).size_full().text_size(13).text_color(t.foreground))
          .when(!this.typing&&!this.message.value(),e=>e.child(div().id("message-placeholder").absolute().inset_0()
            .cursor_text().on_click(()=>this.message.focus()).child(label("Summarize staged changes…",t.dim,12.5)))))
        .child(div().mx(10).h(1).flex_none().bg(generating?t.accent:t.border)
          .when(generating,e=>e.loop("opacity",{from:0.25,to:0.85,period:1500})))
        .child(this.agentBar(t,width,ready,machineAbove?null:machine)))
      .when(!!this.error,el=>el.child(note(this.error)))
      .child(h_flex().h(32).flex_none().gap(8).items_center()
        .child(h_flex().flex_1().min_w(0).gap(7).items_center()
          .child(label(status,generating?t.accent:conflicts?t.blocked:t.muted,12).min_w(0).tooltip(status))
          .when(width>=355&&!generating&&!conflicts,e=>e
            .when(!!totals[0],a=>a.child(label("+"+totals[0],t.ansi2,11.5)))
            .when(!!totals[1],a=>a.child(label("−"+totals[1],t.ansi1,11.5)))))
        .child(button("commit",this.busy==="Commit"?"Committing…":"Commit staged","commit",
          ready&&this.message.value().trim()?cx=>this.run("Commit",cx):null,
          {fill:true,h:32,hint:"Commit all staged changes, including files hidden by search"}).font_medium()));
  }
}
