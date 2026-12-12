import { div } from "gpui-kit";
import { v_flex, h_flex, Popover, InputState, Input, Textarea, TextareaState, Editor, EditorState } from "gpui-base";
import { theme, openOverlay, checking, notify } from "herdr";
import { status, sameHead, stage, commit, sync, target, patch, guard } from "./git.js";
import { installed, models, generate } from "./agents.js";
import { icon, label, gap, line, button, scroll, note, box, close } from "./ui.js";

const version=Symbol.for("git-panel.revision");
export const revision=()=>globalThis[version]||0;
const changed=()=>{globalThis[version]=revision()+1;};
const title=repo=>(repo.on||"Local")+" · "+repo.root.split("/").pop();
const modelKey=(on,a)=>"git-model-"+JSON.stringify([on,a?.key]);

export class Dialog {
  constructor(p,cx) {
    this.p=p; this.repo=p.repo; this.mode=p.mode;
    this.busy=""; this.error=""; this.loading=true;
    this.on=this.repo.on;
    this.agents=[];this.models=[];
    if(this.mode==="commit") {
      this.message=TextareaState.new({placeholder:"Summarize the staged changes…",rows:4});
      this.message.on("change",(_e,cx)=>cx.notify());
      this.message.on("focus",(_e,cx)=>{this.typing=true;cx.notify();});
      this.message.on("blur",(_e,cx)=>{this.typing=false;cx.notify();});
      this.model=InputState.new({placeholder:"Agent default"});
      this.model.on("change",(_e,cx)=>{this.rememberModel();cx.notify();});
    }
    if(checking()) return;
    if(this.mode==="commit") {
      const pref=localStorage.getItem("git-source-"+this.repo.on);
      this.discover(pref==="local"?null:this.repo.on,cx);
    }
    if(!p.inline)this.load(cx);else this.loading=false;
  }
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
    if(this.loading||this.busy||!this.s)return;
    const s=this.s,r=this.repo;
    this.error="";this.busy=action;this.menu=null;cx.notify();
    cx.spawn(async cx=>{
      try {
        if(action==="Stage"||action==="Unstage") {
          await stage(r,s,action==="Unstage",file?.path);
          changed();this.s=await status(r);this.p.inline?.update(this.s,cx);
        } else if(action==="Generate") {
          const before=this.message.value(),model=this.model.value().trim(),a=this.agent,on=this.on;
          await guard(r,s,true);
          const diff=await patch(r,true);
          await guard(r,s,true);
          localStorage.setItem(modelKey(on,a),model);
          const text=await generate(on,a,model,diff);
          await guard(r,s,true);
          if(before!==this.message.value()) throw new Error("Your edits were kept. Generate again to replace them.");
          this.message.set_value(text);
          this.message.focus();
        } else {
          if(action==="Commit") await commit(r,s,this.message.value());
          else await sync(r,s,this.dest,action==="Push");
          changed();
          notify({title:action+" complete",body:title(r)+" · "+(s.branch||"Detached HEAD"),level:"success"});
          if(this.p.inline) {
            this.message.set_value("");
            this.p.inline.refresh(cx);
          } else close();
        }
      } catch(e) {this.error=String(e);}
      finally {this.busy="";cx.notify();}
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

  files(t,locked) {
    const s=this.s, rows=[];
    const section=(title,items,action)=>{
      if(!items.length)return;
      const staged=action==="Unstage";
      rows.push(h_flex().h(31).px(6).items_center().flex_none().gap(7)
        .child(label(title,t.muted,11.5).font_medium()).child(label(String(items.length),t.dim,11))
        .child(gap()).when(!!action,el=>el.child(button("all-"+action,action+" all",null,locked?null:cx=>this.run(action,cx),{h:24}))));
      for(const f of items.slice(0,500)) {
        const name=f.path.split("/").pop(), folder=f.path.slice(0,-name.length);
        rows.push(h_flex().id(title+f.path).flex_none().h(29).px(6).gap(9).rounded(6).items_center().hover(s=>s.bg(t.hover))
          .when(this.p.inline?.selected(f,staged),e=>e.bg(t.selected))
          .child(h_flex().id("review-"+title+f.path).h_full().items_center().gap(9).flex_1().min_w(0).cursor_pointer().tooltip(f.path)
            .on_click((_e,cx)=>this.p.inline?this.p.inline.pick(f,staged,cx):openOverlay({mod:"git-panel",kind:"dialog",width:780,height:600,
              props:{mode:"patch",repo:this.repo,file:f,staged}}))
            .child(label(f.mark,t[["?","A"].includes(f.mark)?"ansi2":["D","U"].includes(f.mark)?"ansi1":"blocked"],11).w(14))
            .child(label(name,t.foreground,12.5).max_w(Math.min(360,(this.p.inline?.width||600)*0.52))).child(label(folder,t.dim,11.5).min_w(0).flex_1()))
          .when(!!f.add,e=>e.child(label("+"+f.add,t.ansi2,11)))
          .when(!!f.del,e=>e.child(label("−"+f.del,t.ansi1,11)))
          .when(!!action,e=>e.child(button(action+f.path,"",staged?"minus":"plus",locked?null:cx=>this.run(action,cx,f),{hint:action+" "+f.path,h:23}))));
      }
      if(items.length>500)rows.push(note("Showing 500 files. Bulk actions apply to the entire group.",false));
    };
    if(!s)return note(this.loading?"Reading changes…":"Refresh to review changes.",false);
    section("Conflicts",s.conflicts,null);section("Staged",s.staged,"Unstage");section("Changes",s.changes,"Stage");
    if(!rows.length)rows.push(div().p(14).text_color(t.muted).child("Working tree clean"));
    return scroll("commit-files",rows);
  }

  picker(t,what,trigger,enabled) {
    if(!enabled) return trigger;
    const host=what==="Machine",agent=what==="Agent";
    const items=host?[{name:this.repo.on,value:this.repo.on},{name:"Local",value:null}]:
      agent?this.agents.map(a=>({name:a.name,value:a})):
      ["",...this.models].map(m=>({name:m||"Agent default",value:m}));
    const value=host?this.on:agent?this.agent:this.model.value().trim();
    const opened=this.menu===what;
    const content=v_flex().id("options-"+what).w(what==="Model"?266:196).p(5).gap(2)
      .rounded(9).bg(t.popover).border_1().border_color(t.border).shadow_lg().text_size(12.5)
      .child(label(what==="Model"?"Model · or type an ID":what,t.muted,11.5).px(8).py(4))
      .child(v_flex().id("choices-"+what).h(Math.min(items.length*30,210)).overflow_y_scrollbar()
        .children(items.map((item,i)=>h_flex().id(what+i).h(30).flex_none().px(8).gap(8).items_center().rounded(5)
          .cursor_pointer().hover(s=>s.bg(t.hover)).on_click((_e,cx)=>{
            this.menu=null;
            if(host) {
              localStorage.setItem("git-source-"+this.repo.on,item.value?"server":"local");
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

  compose() {
    const t=theme(),s=this.s,busy=!!this.busy,locked=busy||this.loading||!!s?.conflicts.length;
    const ready=s?.staged.length&&!locked;
    const selector=(id,text,glyph,enabled,width)=>this.picker(t,id,
      h_flex().id(id).w(width).h(28).gap(6).px(7).rounded(6).items_center().tooltip(id+" · "+text)
        .when(enabled&&!busy,el=>el.cursor_pointer().hover(s=>s.bg(t.hover)))
        .when(this.menu===id,el=>el.bg(t.selected))
        .child(icon(glyph,13).text_color(t.muted)).child(label(text,t.foreground).flex_1().min_w(0))
        .when(enabled,el=>el.child(icon("chevron-down",12).text_color(t.dim))),enabled&&!busy);
    const inline=this.p.inline, tight=(inline?.width||700)<570;
    const machine=()=>selector("Machine",this.on||"Local",this.on?"server":"monitor",!!this.repo.on,tight?122:146);
    const agent=()=>selector("Agent",this.discovering?"Checking…":this.agent?.name||"Select agent","terminal",!!this.agents.length,tight?108:127);
    return v_flex().gap(8).flex_none().px(10).pb(10)
      .when(Boolean(this.agentNote),el=>el.child(note(this.agentNote,false)))
      .child(v_flex().flex_none().rounded(9).bg(t.background).border_1().border_color(this.typing?t.accent:t.input)
        .child(div().h(tight?78:89).p(10).child(Textarea.new(this.message).size_full().text_size(13).text_color(t.foreground)))
        .child(div().mx(10).h(1).bg(t.border))
        .when(tight,e=>e.child(h_flex().h(33).px(6).items_center().gap(4).child(machine()).child(agent())))
        .child(h_flex().h(38).items_center().px(6).gap(3)
          .when(!tight,e=>e.child(machine()).child(agent()))
          .child(h_flex().flex_1().min_w(0).items_center().h(28).px(6).gap(3).rounded(6).bg(t.surface)
            .child(Input.new(this.model).flex_1().min_w(0).h_full().text_size(12).text_color(t.foreground))
            .child(this.picker(t,"Model",div().id("model-arrow").size(21).flex().items_center().justify_center()
              .cursor_pointer().rounded(4).hover(s=>s.bg(t.hover)).text_color(t.muted).tooltip("Choose model or type its ID")
              .child(icon(this.finding?"spinner":"chevron-down",13)),this.agent&&!busy)))
          .child(button("generate",this.busy==="Generate"?"Generating…":"Generate","magic",
            ready&&this.agent?cx=>this.run("Generate",cx):null,{selected:!!ready&&!!this.agent,h:28,
              hint:"Send up to 12,000 characters of staged diff to the selected agent on "+(this.on||"this Mac")}))))
      .when(!!this.error,el=>el.child(note(this.error)))
      .child(h_flex().gap(8).items_center()
        .child(label(s?.conflicts.length?"Resolve conflicts before committing.":s?.staged.length?
          s.staged.length+" staged":"Stage files with +",t.muted,11.5).flex_1().min_w(0))
        .child(button("commit",this.busy==="Commit"?"Committing…":"Commit staged","commit",
          ready&&this.message.value().trim()?cx=>this.run("Commit",cx):null,{fill:true,h:32})));
  }
}
