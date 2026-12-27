'use strict';
(async () => {
  const context = globalThis.__LLE_CONTEXT__;
  if (!context) return;
  if (window.LiveLayoutEditor) window.LiveLayoutEditor.destroy();
  if (document.querySelector('[data-live-layout-editor]')) throw new Error('Reload the page without the old script-based editor before using the extension.');
  const send = async message => { const result = await chrome.runtime.sendMessage({ kind: 'lle', ...message }); if (!result?.ok) throw new Error(result?.error || 'Extension connection lost'); return result.data; };
  let revision = 0;
  const anchor = node => { for (let p = node.parentElement; p; p = p.parentElement) for (const key of ["id", "data-name", "data-testid", "data-lle-id", ...(p.localName==="a"?["href"]:[])]) { const value = p.getAttribute(key); if (value && value.length <= 500) return { tag: p.localName, key, value }; } return null; }; const describe = node => ({ route: location.pathname, anchor: anchor(node), tag: node.localName, text: (node.children.length ? [...node.childNodes].filter(child => child.nodeType === Node.TEXT_NODE).map(child => child.data).join('') : node.textContent).slice(0, 2000), attrs: Object.fromEntries(['id', 'class', 'name', 'data-testid', 'data-lle-id', 'src', 'href', 'alt', 'placeholder', 'aria-label'].map(key => [key, (node.getAttribute(key) || '').slice(0, 2000)])) });
  const decodeSource = encoded => { try { const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/')); return JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, c => c.charCodeAt(0)))); } catch { return null; } }; const decode = node => decodeSource(node.getAttribute('data-lle-source'));
  globalThis.__LLE_BROWSER_PLUGIN__({
    hiddenScope: context.project || 'preview', source: context.mode === 'source', origin: context.origin, autoApply: context.autoApply,
    capabilities: decode, describe,
    request: async (route, options = {}) => {
      if (route === '/manifest') return { version: 1, revision, pages: {} };
      if (route !== '/save') throw new Error('Unsupported source request');
      const db = JSON.parse(options.body), changes = [];
      for (const entries of Object.values(db.pages)) for (const [selector, entry] of Object.entries(entries)) {
        let source = entry.source || document.querySelector(selector)?.getAttribute('data-lle-source');
        const inferred = !source;
        if (!source) {
          if (!entry.descriptor) throw new Error('Original element description is unavailable. Reload and stage the edit again.');
          const result = await send({ action: 'resolve', descriptor: entry.descriptor });
          if (!result.automatic) throw new Error('Source mapping is not unambiguous for ' + selector + '. No files changed. Enable development source mappings for this project; the extension will not guess a file.');
          source = result.automatic;
          entry.source = source;
        }
        let instances = Math.max(1, [...document.querySelectorAll('[data-lle-source]')].filter(n => n.getAttribute('data-lle-source') === source).length);
        if(inferred && decodeSource(source)?.kind==='jsx' && entry.descriptor){
          const expected=entry.descriptor,normalize=value=>String(value||'').replace(/\s+/g,' ').trim(),keys=Object.keys(expected.attrs||{}).filter(key=>expected.attrs[key]);
          if(normalize(expected.text)||keys.length){
            let matching=0,checked=0,selectedCounted=false;const selectedNode=document.querySelector(selector);
            for(const node of document.getElementsByTagName(expected.tag)){
              if(++checked>12000)break;
              const actual=describe(node);
              if(normalize(actual.text)===normalize(expected.text)&&keys.every(key=>normalize(actual.attrs[key])===normalize(expected.attrs[key]))){matching++;if(node===selectedNode)selectedCounted=true;}
            }
            instances=Math.max(instances,matching+(selectedNode&&!selectedCounted?1:0));
          }
        }
        changes.push({ ...entry, source, instances });
      }
      const plan = await send({ action: 'plan', changes });
      // Every code write requires source review.
      const approved = await reviewPlan(plan);
      if (!approved) throw new Error('Source Apply cancelled. Preview was kept.');
      const result = await send({ action: 'apply', plan: plan.plan });
      // Static servers have no HMR. Reload after source Apply, never for previews.
      if (changes.some(change => !document.querySelector('[data-lle-source="' + CSS.escape(change.source) + '"]'))) setTimeout(() => location.reload(), 900);
      return { ...result, revision: ++revision };
    }
  });
  function changedContext(before, after) {
    const left=before.split(/\r?\n/), right=after.split(/\r?\n/);
    let start=0, suffix=0;
    while(start<left.length && start<right.length && left[start]===right[start]) start++;
    while(suffix<left.length-start && suffix<right.length-start && left[left.length-1-suffix]===right[right.length-1-suffix]) suffix++;
    const first=Math.max(0,start-3);
    const excerpt=lines=>({line:first+1,text:lines.slice(first,Math.min(lines.length,lines.length-suffix+3)).join('\n')});
    const context=[excerpt(left),excerpt(right)];
    if(context.some(part=>part.text.length>6000)){
      const a=context[0].text,b=context[1].text;let prefix=0,tail=0;
      while(prefix<a.length&&prefix<b.length&&a[prefix]===b[prefix])prefix++;
      while(tail<a.length-prefix&&tail<b.length-prefix&&a[a.length-1-tail]===b[b.length-1-tail])tail++;
      const from=Math.max(0,prefix-350);
      for(const part of context){const original=part.text,to=Math.min(original.length,original.length-tail+350);part.line+=original.slice(0,from).split('\n').length-1;part.text=(from?'…\n':'')+original.slice(from,to)+(to<original.length?'\n…':'');}
    }
    return context;
  }
  function reviewPlan(plan) {
    return new Promise(resolve => {
      const owner = window.LiveForgeEditor?.getControlsWindow?.();
      const reviewDocument = owner?.document || document;
      const host = reviewDocument.createElement('div'); host.dataset.lleReview = ''; host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
      host.dataset.lleStep = 'review';
      const shadow = host.attachShadow({ mode: 'closed' });
      shadow.innerHTML = `<style>:host{font:14px/1.5 system-ui;color:#17233d}.backdrop{position:fixed;inset:0;background:#14243b88;display:grid;place-items:center;backdrop-filter:blur(6px)}section{background:#f5f6ff;border:1px solid #fff;border-radius:20px;width:min(1050px,94vw);max-height:90vh;overflow:auto;padding:24px;box-sizing:border-box}h2{margin:0 0 8px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:white;padding:14px;border:1px solid #ccd2e5;border-radius:10px;font:12px/1.6 ui-monospace,monospace;max-height:300px;overflow:auto;margin:8px 0 12px}.before pre{border-left:3px solid #c76874}.after pre{border-left:3px solid #3c9870}details{margin:8px 0 20px}summary{cursor:pointer;color:#455570}.actions{position:sticky;bottom:-24px;background:#f5f6ff;padding:8px 0 4px;display:flex;flex-wrap:wrap;gap:8px}.columns{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}@media(max-width:700px){.columns{grid-template-columns:minmax(0,1fr)}}button{font:600 14px system-ui;padding:10px 18px;border-radius:10px;border:1px solid #b8b4d4;cursor:pointer;margin:8px 8px 0 0}#apply{background:#171522;color:white}p{color:#455570}</style><div class="backdrop"><section role="dialog" aria-modal="true" aria-label="Review source changes"><h2>Apply source changes</h2><p>These original files will change. Shared declarations can affect other component instances.</p><div id="files"></div><div class="actions"><button id="apply">Apply these source changes</button><button id="cancel">Keep preview only</button></div></section></div>`;
      const list = shadow.getElementById('files');
      for (const file of plan.files) {
        const title = document.createElement('h3'); title.textContent = file.file;
        const columns = document.createElement('div'); columns.className = 'columns';
        const context=changedContext(file.before,file.after);
        for(const [index,label] of ['Before','After'].entries()){
          const col=document.createElement('div'),head=document.createElement('strong'),pre=document.createElement('pre');
          col.className=index?'after':'before';head.textContent=label+' · line '+context[index].line;pre.textContent=context[index].text;col.append(head,pre);columns.append(col);
        }
        const full=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Show complete files';full.append(summary);
        const fullColumns=document.createElement('div');fullColumns.className='columns';
        for(const [label,text] of [['Before',file.before],['After',file.after]]){const col=document.createElement('div'),head=document.createElement('strong'),pre=document.createElement('pre');head.textContent=label;pre.textContent=text;col.append(head,pre);fullColumns.append(col);}
        full.append(fullColumns);list.append(title,columns,full);
      }
      const cancelOnClose = () => done(false);
      const done = value => { owner?.removeEventListener('pagehide', cancelOnClose); host.remove(); resolve(value); };
      owner?.addEventListener('pagehide', cancelOnClose, { once:true });
      shadow.getElementById('apply').onclick = () => done(true); shadow.getElementById('cancel').onclick = () => done(false);
      reviewDocument.documentElement.append(host);
      shadow.getElementById('cancel').focus({preventScroll:true});
    });
  }
})();
