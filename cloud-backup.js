/* Google Drive backups: browser-only OAuth, no persisted tokens. */
(() => {
const clientId="735036103853-vlgnug6eaqdodgm77tkgqh4t4se7733c.apps.googleusercontent.com";
const scope="https://www.googleapis.com/auth/drive.file";
const root="https://www.googleapis.com/drive/v3/files";
const folderName="German Flashcards Backups";
let token="", expires=0, client, busy=false, timer, lastFingerprint="", folderId="";
const status=document.getElementById("cloudBackupStatus");
const say=s=>{status.textContent=s;};
const valid=()=>token && Date.now()<expires;
async function request(url,opts={}) {
 if(!valid()) throw Error("Reconnect Google Drive");
 const r=await fetch(url,{...opts,headers:{...opts.headers,Authorization:"Bearer "+token}});
 if(r.status===401){token="";throw Error("Google session expired; reconnect");}
 if(!r.ok)throw Error("Drive request failed ("+r.status+")");
 return r;
}
async function list(q) {
 let out=[],pageToken="";
 do {const p=new URLSearchParams({q,fields:"nextPageToken,files(id,name,createdTime,modifiedTime)",pageSize:"1000"});
 if(pageToken)p.set("pageToken",pageToken);
 const data=await (await request(root+"?"+p)).json();out.push(...data.files);pageToken=data.nextPageToken||"";
 }while(pageToken);return out;
}
async function folder(){
 if(folderId)return folderId;
 const matches=await list("trashed = false and mimeType = 'application/vnd.google-apps.folder' and name = '"+folderName+"'");
 if(matches.length>1)throw Error("Multiple backup folders; resolve duplicates first");
 if(matches.length) return folderId=matches[0].id;
 const data=await (await request(root+"?fields=id",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:folderName,mimeType:"application/vnd.google-apps.folder"})})).json();
 return folderId=data.id;
}
async function files(){return (await list("trashed = false and '"+await folder()+"' in parents")).filter(f=>/^german-flashcards-\d{4}-\d{2}-\d{2}\.json$/.test(f.name)).sort((a,b)=>b.name.localeCompare(a.name));}
async function backup(){
 if(busy)return;
 if(!valid()){say("Google Drive disconnected. Connect to resume automatic backups.");return;}
 busy=true;
 try{
 await window.flashcardsReady;
 const raw=backupSnapshot(), obj=JSON.parse(raw);decodeBackup(obj);
 const fingerprint=JSON.stringify({...obj,exportedAt:null});
 const day=new Date().toISOString().slice(0,10), name="german-flashcards-"+day+".json";
 const existing=await files(), same=existing.filter(f=>f.name===name);
 if(same.length>1)throw Error("Duplicate daily backup; resolve before writing");
 if(fingerprint===lastFingerprint && same.length)return;
 if(same.length){
 const previous=await (await request(root+"/"+same[0].id+"?alt=media")).json();
 if(JSON.stringify({...previous,exportedAt:null})===fingerprint){lastFingerprint=fingerprint;say("Backup verified: "+previous.exportedAt);return;}
 if(!confirm("A different backup already exists for today. Replace it with this device's current progress?")){say("Backup skipped to protect existing cloud progress.");return;}
 }
 const boundary="flashcards_"+crypto.randomUUID();
 const meta=same.length?{}:{name,parents:[await folder()]};
 const body="--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+JSON.stringify(meta)+"\r\n--"+boundary+"\r\nContent-Type: application/json\r\n\r\n"+raw+"\r\n--"+boundary+"--";
 const url="https://www.googleapis.com/upload/drive/v3/files"+(same.length?"/"+same[0].id:"")+"?uploadType=multipart&fields=id";
 const saved=await (await request(url,{method:same.length?"PATCH":"POST",headers:{"Content-Type":"multipart/related; boundary="+boundary},body})).json();
 const check=await (await request(root+"/"+saved.id+"?alt=media")).text();
 if(check!==raw)throw Error("Backup verification failed");
 lastFingerprint=fingerprint;say("Backup verified: "+obj.exportedAt);
 // Preserve older files until secondary-copy verification can be coordinated.
 }catch(e){say(e.message);}finally{busy=false;}
}
function queue(){clearTimeout(timer);timer=setTimeout(backup,2500);}
document.getElementById("cloudConnect").onclick=()=>{
 if(!window.google?.accounts?.oauth2){say("Google sign-in unavailable; try again online.");return;}
 client=google.accounts.oauth2.initTokenClient({client_id:clientId,scope,callback:r=>{
 if(r.error){say("Google sign-in failed: "+r.error);return;}
 token=r.access_token;expires=Date.now()+Number(r.expires_in)*1000-30000;folderId="";lastFingerprint="";backup();
 },error_callback:()=>say("Google sign-in cancelled or blocked.")});
 client.requestAccessToken({prompt:""});
};
document.getElementById("cloudNow").onclick=backup;
document.getElementById("cloudRestore").onclick=async()=>{
 try{if(busy)throw Error("Backup in progress");if(!valid())throw Error("Connect Google Drive first");
 const choices=await files();if(!choices.length)throw Error("No cloud backups found");
 const choice=prompt("Choose backup number:\n"+choices.slice(0,7).map((f,i)=>(i+1)+": "+f.name).join("\n"),"1");
 if(choice===null)return;const selected=choices.slice(0,7)[Number(choice)-1];if(!selected)throw Error("Invalid selection");
 const raw=await (await request(root+"/"+selected.id+"?alt=media")).text();decodeBackup(JSON.parse(raw));await window.flashcardsReady;restoreBackup(raw);
 }catch(e){say(e.message);}
};
document.addEventListener("visibilitychange",()=>{if(!document.hidden)queue();});
window.addEventListener("pageshow",queue);
window.addEventListener("online",queue);
window.addEventListener("flashcards-state-changed",queue);
say("Connect Google Drive to enable cloud backups for this session.");
})();