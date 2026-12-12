import {div} from "gpui-kit";
import {v_flex,h_flex,Input,InputState,ScrollHandle,Scrollbar,v_virtual_list} from "gpui-base";
import {theme,notify,settings,checking} from "herdr";
import {git} from "./git.js";
import {button,label,icon,line,note,close,delayedHint} from "./ui.js";

const opts=["--no-color","--no-ext-diff","--no-textconv","--no-show-signature","--diff-merges=first-parent","-M"];
export async function manifest(repo,id) {
  const out=await git(repo,["show",...opts,"--format=%b%x00","--raw","--numstat","-z",id,"--"]);
  const fields=out.split("\0"), body=fields[0].trim(), files=[];
  let i=1;
  while(i<fields.length && !fields[i])i++;
  while(i<fields.length && fields[i].trimStart().startsWith(":")) {
    const mark=fields[i++].trim().split(" ").pop()[0];
    const old=mark==="R" || mark==="C"?fields[i++]:null;
    files.push({mark,old,path:fields[i++],add:0,del:0});
  }
  const byName=new Map(files.map(file=>[file.path,file]));
  while(i<fields.length) {
    const record=fields[i++];
    if(!record)continue;
    const [a,d,...parts]=record.split("\t");
    let path=parts.join("\t");
    if(!path){i++;path=fields[i++];}
    const entry=byName.get(path);
    if(entry)Object.assign(entry,{add:Number(a)||0,del:Number(d)||0,binary:a==="-"});
  }
  return {body,files};
}

export async function filePatch(repo,id,f) {
  const text=await git(repo,["show",...opts,"--format=","--patch",id,"--",...(f.old?[f.old]:[]),f.path]);
  return parseDiff(text);
}
export function parseDiff(text) {
  let a=0,b=0,hunk=false,width=0;
  const rows=[];
  for(const line of text.split("\n")) {
    const match=/^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    let left="",right="",kind=line[0];
    if(match){a=Number(match[1]);b=Number(match[2]);hunk=true;kind="@";}
    if(!hunk||!line)continue;
    if(kind==="-"||kind===" ")left=String(a++);
    if(kind==="+"||kind===" ")right=String(b++);
    const content=(kind==="@"?line:line.slice(1)).replace(/\t/g,"    ");
    width=Math.max(width,content.length+(content.match(/[^\x00-\xff]/g)||[]).length);
    rows.push({left,right,kind,content});
  }
  return {rows,width,metadata:text.split("\n").filter(l=>/^(old mode|new mode|rename|similarity|Binary|new file|deleted file)/.test(l)).join("\n")};
}

function totals(t,add,del) {
  return h_flex().flex_none().gap(7).items_center()
    .when(add>0,e=>e.child(label("+"+add,t.ansi2,11.5)))
    .when(del>0,e=>e.child(label("−"+del,t.ansi1,11.5)));
}
export class PatchPane {
  diffRow(row,t) {
    const {left,right,kind,content}=row;
    const color=kind==="+"?t.ansi2:kind==="-"?t.ansi1:null;
    if(kind==="@")return div().w_full().px(12).h(22).flex_none().bg(t.raised).text_color(t.muted).truncate().child(content);
    return h_flex().w_full().h(22).items_center().gap(7).flex_none().pr(12)
      .when(!!color,e=>e.bg(color+"18"))
      .child(label(left,t.dim,11).w(42).flex_none().text_right())
      .child(label(right,t.dim,11).w(38).flex_none().text_right())
      .child(div().w(12).flex_none().text_color(color||t.dim).child(kind))
      .child(div().flex_1().min_w(0).truncate().child(content||" "));
  }
  patch(t) {
    const f=this.file, d=this.diff;
    if(this.error)return div().p(15).child(note(this.error));
    if(!f && this.loading && !this.filesHint?.())return div();
    if(!f||(this.filtered&&!this.filtered().length))return div().p(15).child(note(this.loading?"Reading files…":this.files.length?"No matching files":"This commit has no file changes.",false));
    const id="patch-"+(this.prefix||"")+f.path;
    const msg=f.binary?"Binary file · no text preview":!d?"Loading diff…":d.rows.length?"":d.metadata||"No text changes.";
    return v_flex().size_full().min_w(0)
      .child(h_flex().px(11).h(42).gap(8).flex_none().items_center()
        .child(label(f.path,t.foreground,12).flex_1().min_w(0))
        .child(button("path","","copy",cx=>{cx.write_to_clipboard(f.path);notify({title:"Path copied"});},{hint:"Copy path"})))
      .child(line())
      .when(!!msg && (f.binary || !!d || this.diffHint?.()),e=>e.child(div().p(14).child(note(msg,false))))
      .when(!msg,e=>e.child(div().flex_1().min_h(0).relative().font_family(settings().font_family||"Menlo").text_size(12)
        .child(div().id(id+"-x").size_full().overflow_x_scrollbar()
          .child(div().h_full().w_full().min_w(Math.max(300,Math.min(7000,d.width*8+145)))
            .child(v_virtual_list(id,d.rows.length,22,i=>String(i),
              range=>d.rows.slice(range.start,range.end).map(row=>this.diffRow(row,t))).size_full())))
        .child(Scrollbar.vertical(id).viewport_from_layout().absolute().inset_0())));
  }
}
export class Review extends PatchPane {
  constructor(p,cx) {
    super();
    this.repo=p.repo;this.item=p.item;this.files=[];this.cache=new Map();
    this.loading=true;this.scroll=ScrollHandle.new();this.focus=cx.focus_handle();
    this.filter=InputState.new({placeholder:"Filter files"});
    this.filter.on("change",(_,cx)=>{
      const files=this.filtered();
      if(files.length&&!files.includes(this.file))this.select(files[0],cx);
      this.scroll.scroll_to_item(0);cx.notify();
    });
    if(checking())return;
    this.focus.focus();
    this.filesHint=delayedHint(cx,()=>this.loading);
    cx.spawn(async cx=>{
      try{
        Object.assign(this,await manifest(p.repo,p.item.id));
        if(this.files.length)this.select(this.files[0],cx);
      }catch(e){this.error=String(e);}
      finally{this.loading=false;cx.notify();}
    });
  }
  filtered() {
    const q=this.filter.value().trim().toLowerCase();
    return q?this.files.filter(f=>(f.path+" "+(f.old||"")).toLowerCase().includes(q)):this.files;
  }
  select(f,cx) {
    this.file=f;this.error=null;
    this.diff=this.cache.get(f.path);
    if(!this.diff && !f.binary)this.diffHint=delayedHint(cx,()=>this.file===f && !this.diff && !this.error);
    if(!this.diff && !f.binary)cx.spawn(async cx=>{
      try {
        const data=await filePatch(this.repo,this.item.id,f);
        if(this.cache.size>=10)this.cache.delete(this.cache.keys().next().value);
        this.cache.set(f.path,data);
        if(this.file===f)this.diff=data;
      }catch(e){if(this.file===f)this.error=String(e);}
      cx.notify();
    });
    cx.notify();
  }
  fileRow(f,t) {
    const name=f.path.split("/").pop(), dir=f.old?"from "+f.old:f.path.slice(0,-name.length-1);
    const tone=f.mark==="A"?t.ansi2:f.mark==="D"?t.ansi1:f.mark==="R"?t.accent:t.blocked;
    return h_flex().id("review-"+f.path).h(dir?45:34).flex_none().items_center().px(8).gap(8)
      .rounded(6).cursor_pointer().tooltip((f.old?f.old+" → ":"")+f.path)
      .when(f===this.file,e=>e.bg(t.selected)).when(f!==this.file,e=>e.hover(s=>s.bg(t.hover)))
      .on_click((_e,cx)=>this.select(f,cx))
      .child(label(f.mark,tone,11).font_medium().w(13).flex_none())
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(label(name,t.foreground,12.5).font_medium())
        .when(!!dir,e=>e.child(label(dir,t.dim,11))))
      .child(f.binary?label("Binary",t.dim,11):totals(t,f.add,f.del));
  }
  render() {
    const t=theme(),c=this.item,all=this.files,files=this.filtered();
    const n=files.length,idx=files.indexOf(this.file);
    const move=(delta,cx)=>{const i=idx+delta;if(files[i]){this.select(files[i],cx);this.scroll.scroll_to_item(i);}};
    return v_flex().id("commit-review").size_full().text_size(13).text_color(t.foreground).bg(t.popover).track_focus(this.focus)
      .on_key_down((e,cx)=>{if(e.key==="up"||e.key==="down"){cx.stop_propagation();move(e.key==="up"?-1:1,cx);}})
      .child(v_flex().flex_none().px(18).py(14).gap(6)
        .child(h_flex().gap(10).items_center()
          .child(label(c.title||"(no subject)",t.foreground,15).font_semibold().flex_1().min_w(0))
          .child(button("sha",c.id.slice(0,8),"copy",cx=>{cx.write_to_clipboard(c.id);notify({title:"Commit hash copied"});},{hint:"Copy commit hash"}))
          .child(button("close","","x",close,{hint:"Close"})))
        .child(h_flex().gap(10).items_center().child(label(c.author,t.muted))
          .child(label(new Date(c.time*1000).toLocaleString(),t.dim,11.5))
          .when(c.parents.length>1,e=>e.child(label("Merge · first parent",t.accent,11.5)))
          .child(label((this.repo.on||"Local")+" · "+this.repo.root.split("/").pop(),t.dim,11.5).flex_1().min_w(0).text_right()))
        .when(!!this.body,e=>e.child(div().id("commit-body").max_h(75).overflow_y_scrollbar().text_color(t.muted).text_size(12).child(this.body))))
      .child(line())
      .child(h_flex().flex_1().min_h(0).overflow_hidden().items_start()
        .child(v_flex().w(310).h_full().flex_none().min_h(0).overflow_hidden().border_r(1).border_color(t.border)
          .child(h_flex().px(14).h(42).gap(8).flex_none().items_center()
            .child(label("Files changed",t.foreground,12.5).font_medium())
            .child(label(n===all.length?String(n):n+"/"+all.length,t.dim).flex_1())
            .child(totals(t,all.reduce((v,f)=>v+f.add,0),all.reduce((v,f)=>v+f.del,0))))
          .child(div().px(11).pb(8).child(Input.new(this.filter).h(29).px(9).rounded(6).border_1().border_color(t.input)
            .bg(t.background).items_center().text_size(12).text_color(t.foreground)))
          .child(div().relative().flex_1().min_h(0)
            .child(v_flex().id("files-changed").absolute().inset_0().px(6).overflow_y_scrollbar().track_scroll(this.scroll)
              .children(files.map(f=>this.fileRow(f,t)))))
          .child(h_flex().h(38).px(10).items_center().flex_none().border_t(1).border_color(t.border)
            .child(label(n?(idx+1)+" of "+n:"",t.dim,11.5).flex_1())
            .child(button("prev","","up",idx>0?cx=>move(-1,cx):null,{hint:"Previous file"}))
            .child(button("next","","down",idx+1<n?cx=>move(1,cx):null,{hint:"Next file"}))))
        .child(div().min_w(0).flex_1().h_full().bg(t.background).child(this.patch(t))));
  }
}
