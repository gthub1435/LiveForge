'use strict';
const $=id=>document.getElementById(id);
(async()=>{
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true}); let origin,local=false,project;
 try{const u=new URL(tab.url);origin=u.origin;local=['http:','https:'].includes(u.protocol)&&['localhost','127.0.0.1','[::1]'].includes(u.hostname);}catch{}
 $('id').textContent=chrome.runtime.id;$('local').hidden=!local;
 const send=async m=>{const r=await chrome.runtime.sendMessage({kind:'lle',tab:tab?.id,...m});if(!r?.ok)throw Error(r?.error||'Connection failed');return r.data;};
 const status=s=>{$('status').textContent=s;};
 function stage(s){for(const k of ['home','permissions','help'])$(k).hidden=k!==s;status('');}
 function showProject(p){project=p;$('binding').textContent=p?'✓ '+p.name+' connected':'Choose the folder serving '+origin;$('binding').className=p?'success':'';$('continue').disabled=!p;$('connected').textContent=p?'✓ '+p.name+' connected':'';}
 async function refresh(){if(!local)return;try{const r=await send({action:'ping'});showProject(r.projects.find(p=>p.origin===origin));const pending=await send({action:'picker-status'});if(pending?.state==='pending')status('Folder picker is open. Reopen LiveForge after choosing a folder.');else if(pending?.state==='error')status(pending.error);else if(pending?.state==='done'&&pending.cancelled)status('Selection cancelled. Existing connection preserved.');}catch(e){status('Local companion unavailable. Open Settings for installation instructions. '+e.message);}}
 async function connect(action){$('browse').disabled=$('connect').disabled=true;status('Connecting…');try{const r=await send({action,root:$('root').value.trim().replace(/^"(.*)"$/,'$1')});if(r.cancelled)status('Selection cancelled.');else{showProject(r.project||r);status('Project connected. Select OK — Continue.');}}catch(e){status(e.message);}finally{$('browse').disabled=$('connect').disabled=false;}}
 $('browse').onclick=()=>connect('choose-folder');$('connect').onclick=()=>connect('connect');$('continue').onclick=()=>{if(project)stage('permissions');};$('back').onclick=()=>stage('home');$('settings').onclick=()=>stage('help');$('helpBack').onclick=()=>stage('home');
 async function start(mode){$('source').disabled=$('preview').disabled=true;status('Starting editor…');try{await send({action:'start',mode,allowShared:$('shared').checked,allowTokenOverride:$('tokens').checked});window.close();}catch(e){status(e.message);$('source').disabled=$('preview').disabled=false;}}
 const results = { extensionVersion: chrome.runtime.getManifest().version, browserUserAgent: navigator.userAgent };
 const checkNames = {
   passed: 'Passed', failed: 'Failed', skipped: 'Skipped'
 };
 async function runDeviceCheck(edit) {
   const buttons = ['checkSetup', 'testEditing', 'exportResults'].map($);
   buttons.forEach(button => { button.disabled = true; });
   $('deviceResults').replaceChildren(); $('deviceResults').hidden = false;
   $('repairSetup').hidden = true;
   status(edit ? 'Testing editing in a disposable project…' : 'Checking local setup…');
   const add = (name, state, detail) => ({ name, status: state, ...(detail ? { detail } : {}) });
   const checks = [];
   let repair = false;
   try {
     const info = await send({ action: 'device-setup' });
     results.device = info;
     checks.push(add('Companion connection', 'passed'));
     const supported = Number(info.node.split('.')[0]) >= 20;
     checks.push(add('Node.js 20+', supported ? 'passed' : 'failed', info.node));
     checks.push(add('npm', info.npm ? 'passed' : 'failed', info.npm));
     repair = !supported || !info.npm;
   } catch {
     delete results.device;
     checks.push(add('Companion diagnostics', 'failed', 'Install or update the companion for this build.'));
     repair = true;
   }
   results.setup = checks;
   if (edit) {
     try {
       results.editing = results.device
         ? await send({ action: 'device-edit' })
         : [add('Disposable project', 'skipped', 'Companion diagnostics unavailable.')];
     } catch {
       results.editing = [add('Disposable project', 'failed', 'The companion could not complete the test.')];
     }
   } else delete results.editing;
   results.checkedAt = new Date().toISOString();
   for (const check of [...checks, ...(results.editing || [])]) {
     const item = document.createElement('li');
     item.textContent = checkNames[check.status] + ' · ' + check.name + (check.detail ? ' (' + check.detail + ')' : '');
     $('deviceResults').append(item);
   }
   $('repairSetup').hidden = !repair;
   buttons.forEach(button => { button.disabled = false; });
   status(edit ? 'Checks finished. Browser rendering and installer lifecycle require separate tests.' : 'Setup check finished.');
 }
 $('checkSetup').onclick = () => runDeviceCheck(false);
 $('testEditing').onclick = () => runDeviceCheck(true);
 $('exportResults').onclick = () => {
   const url = URL.createObjectURL(new Blob([JSON.stringify(results, null, 2)], { type: 'application/json' }));
   const link = document.createElement('a');
   link.href = url; link.download = 'liveforge-device-check.json'; link.click();
   setTimeout(() => URL.revokeObjectURL(url), 1000);
 };
 $('source').onclick=()=>start('source');$('preview').onclick=()=>start('preview');await refresh();
})().catch(e=>{$('status').textContent=e.message;});
