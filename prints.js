(() => {
  'use strict';
  const key='ward-print-selection-v1';
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let catalogue;
  const data=fetch('/prints-catalogue.json').then(r=>{if(!r.ok)throw Error('Catalogue unavailable');return r.json();}).then(c=>catalogue=c);
  function read(){try{const ids=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(ids)?new Set(ids.filter(id=>typeof id==='string')):new Set();}catch{return new Set();}}
  let selected=read();
  const escape=text=>String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function known(){return catalogue?catalogue.works.filter(w=>selected.has(w.id)):[];}

  function listingScope() {
    const query = new URLSearchParams(location.search);
    const series = query.get('series');
    const scope = new URLSearchParams();
    if (catalogue.series.some(entry => entry.id === series)) scope.set('series', series);
    return scope;
  }

  function scopedPath(path, scope) {
    const search = scope.toString();
    return search ? `${path}/?${search}` : path + "/";
  }

  function sync(){
    const count=catalogue?known().length:selected.size;
    document.querySelectorAll('[data-selection-count]').forEach(n=>n.textContent=count);
    document.querySelectorAll('[data-saved-selection]').forEach(link => {
      link.hidden = !count;
    });
    document.querySelectorAll('[data-select-work]').forEach(b=>{
      const on=selected.has(b.dataset.selectWork),work=catalogue?.works.find(w=>w.id===b.dataset.selectWork);
      b.setAttribute('aria-pressed',String(on));
      b.textContent=b.classList.contains('selection-action')?(on?'remove from selection −':'save to selection +'):(on?'−':'+');
      if(work)b.setAttribute('aria-label',`${on?'Remove':'Add'} ${work.detailTitle || work.title} ${on?'from':'to'} selection`);
    });
  }
  function selectionPage(root) {
    const content = root.querySelector('[data-selection-content]');
    if (!content) return;
    const works = known();
    const scope = listingScope();
    const browse = scopedPath('/prints', scope);
    root.querySelector('[data-continue-prints]').href = browse;
    content.innerHTML = works.length ? works.map(work => {
      const item = scopedPath('/prints/' + work.id, scope);
      const title = escape(work.detailTitle || work.title);
      return `<article class="selection-work"><a class="selection-artwork" href="${item}" data-nav><img src="/assets/${work.id}-640.webp" alt="${escape(work.alt)}" width="${work.width}" height="${work.height}" decoding="async"><span>${title}</span></a><button type="button" data-select-work="${work.id}" aria-label="Remove ${title} from selection">−</button></article>`;
    }).join('') : `<div class="selection-empty"><p>Save prints to request them together.</p><a href="${browse}" data-nav>browse prints <span class="print-arrow" aria-hidden="true"></span></a></div>`;

    const link = root.querySelector('[data-selection-enquire]');
    link.hidden = !works.length;
    if (works.length) {
      const artworks = works.map(work => `${work.detailTitle || work.title} [${work.id}]
${location.origin}/prints/${work.id}/`).join('\n\n');
      const body = `Hello Ward,

I'd like to order these prints:

${artworks}

Please confirm sizes, framing options, edition availability and delivery costs.

Delivery city and country:
Preferred size or framing (optional):`;
      link.href = `mailto:${catalogue.contactEmail}?subject=${encodeURIComponent('Print order request')}&body=${encodeURIComponent(body)}`;
    }
    root.querySelector('[data-selection-note]').hidden = !works.length;
    sync();
  }

  function updateFilterCue(row) {
    const remaining = row.scrollWidth - row.clientWidth - row.scrollLeft;
    row.parentElement.toggleAttribute('data-more-filters', remaining > 2);
  }
  const filterResize = new ResizeObserver(entries => {
    for (const {target} of entries) updateFilterCue(target);
  });
  function mountFilterCue(root) {
    filterResize.disconnect();
    const row = root.querySelector('.print-filters');
    if (!row) return;
    filterResize.observe(row);
    row.addEventListener('scroll', () => updateFilterCue(row), {passive: true});
  }
  function applyFilter(root, scope, animate=false){
    const grid=root.querySelector('.prints-grid');
    if(!grid)return;
    const filters=Array.from(root.querySelectorAll('[data-filter-series]'));
    const series = scope.get('series') || 'all';
    const previous=filters.find(button=>button.getAttribute('aria-pressed')==='true')?.dataset.filterSeries;
    filters.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.filterSeries===series)));
    const active = filters.find(button => button.dataset.filterSeries === series);
    if (active) {
      const row = active.parentElement;
      const rowEdge = row.getBoundingClientRect();
      const buttonEdge = active.getBoundingClientRect();
      const left = buttonEdge.left - rowEdge.left - 8;
      const right = buttonEdge.right - rowEdge.right + 24;
      row.scrollLeft += left < 0 ? left : Math.max(0, right);
      updateFilterCue(row);
    }
    grid.classList.toggle('is-filtered',series!=='all');

    let visible=0;
    for(const card of grid.querySelectorAll('[data-print-series]')){
      const show = series === 'all' || card.dataset.printSeries === series;
      card.hidden=!show;
      if(!show)continue;
      card.querySelector('a[data-nav]').href = scopedPath('/prints/' + card.dataset.workId, scope);
      visible++;
    }
    root.querySelector('[data-print-results]').textContent = `${visible} ${visible === 1 ? 'print' : 'prints'}`;
    root.querySelector('.selection-link').href = scopedPath('/prints/selection', scope);
    if(animate&&previous!==series&&!reduced.matches){
      grid.getAnimations().forEach(animation=>animation.cancel());
      grid.animate([{opacity:.55, filter:'blur(1.5px)'},{opacity:1, filter:'blur(0px)'}],{
        duration:420,easing:'cubic-bezier(.22,1,.36,1)'
      });
    }
  }
  function printLinks(root, scope) {
    const back = root.querySelector('.print-back');
    if (!back) return;
    back.href = scopedPath('/prints', scope);
    back.textContent = scope.toString() ? 'back to prints' : 'all prints';
    root.querySelector('[data-saved-selection]').href = scopedPath('/prints/selection', scope);
  }
  function galleryLink(root,id){
    const label=root.querySelector('.series-label');if(!label||root.dataset.view==='fullscreen')return;
    let link=label.querySelector('[data-print-current]');const work=catalogue?.works.find(w=>w.id===id);
    if(!work){link?.remove();return;}
    if(!link){link=document.createElement('a');link.dataset.printCurrent='';link.dataset.nav='';link.className='print-available';label.append(link);}
    link.href='/prints/'+work.id+'/';link.textContent='print details';
  }
  const countryKey = 'ward-print-country-v1';
  const europeanCountries = new Set(
    'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB CH NO IS'.split(' ')
  );
  const validCountry = country => typeof country === 'string' && /^[A-Z]{2}$/.test(country);
  let countryLookup;

  async function visitorCountry() {
    try {
      const cached = sessionStorage.getItem(countryKey);
      if (validCountry(cached)) return cached;
    } catch {}
    try {
      const response = await fetch('https://api.country.is/', {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(2500)
      });
      if (!response.ok) return;
      const { country } = await response.json();
      if (!validCountry(country)) return;
      try { sessionStorage.setItem(countryKey, country); } catch {}
      return country;
    } catch {}
  }

  async function applyRegionalPrintPrice(root) {
    const row = root.querySelector('.print-information .print-price-option');
    if (!row) return;
    countryLookup ??= visitorCountry();
    const country = await countryLookup;
    if (!root.isConnected || !europeanCountries.has(country)) return;

    const href = row.getAttribute('href');
    const label = row.getAttribute('aria-label');
    const priceText = row.querySelector('.print-option-price')?.firstChild;
    if (priceText?.nodeType !== Node.TEXT_NODE) return;
    const usd = priceText.nodeValue.trim();
    if (!/^US\$[\d,]+$/.test(usd)) return;
    const euro = '€' + usd.slice(3);
    const usdInEmail = encodeURIComponent(usd);
    if (!href?.includes(usdInEmail) || !label?.endsWith(usd)) return;

    row.setAttribute('href', href.replace(usdInEmail, encodeURIComponent(euro)));
    row.setAttribute('aria-label', label.slice(0, -usd.length) + euro);
    priceText.nodeValue = euro + ' ';
  }

  async function mount(root){
    void applyRegionalPrintPrice(root);
    mountFilterCue(root);
    try{await data;if(!root.isConnected)return;
      const scope = listingScope();
      sync();
      applyFilter(root, scope);
      printLinks(root, scope);
      selectionPage(root);
      galleryLink(root, root.dataset.activeArtwork || root.querySelector('.frame')?.dataset.id);
    }
    catch{if(root.dataset.view==='selection')root.querySelector('[data-selection-content]').textContent='The selection could not load. Please refresh to try again.';}
  }
  document.addEventListener('ward:active-artwork',e=>galleryLink(document.querySelector('main'),e.detail.id));
  document.addEventListener('click',async e=>{
    const select=e.target.closest('[data-select-work]');
    if(select){await data.catch(()=>{});if(!catalogue?.works.some(w=>w.id===select.dataset.selectWork))return;
      const id=select.dataset.selectWork;selected.has(id)?selected.delete(id):selected.add(id);
      let stored=true;try{localStorage.setItem(key,JSON.stringify([...selected]));}catch{stored=false;}
      const root = document.querySelector('main');
      const selectedCard = select.closest('.selection-work');
      const adjacent = selectedCard?.nextElementSibling || selectedCard?.previousElementSibling;
      const nextRemove = adjacent?.querySelector('[data-select-work]')?.dataset.selectWork;
      const restoreFocus = selectedCard && select === document.activeElement;
      selectionPage(root);
      sync();
      if (restoreFocus) {
        const nextControl = nextRemove && root.querySelector('[data-select-work="' + nextRemove + '"]');
        (nextControl || root.querySelector('[data-continue-prints]')).focus();
      }
      let status=root.querySelector('.selection-status');if(!status){status=document.createElement('p');status.className='selection-status visually-hidden';status.setAttribute('role','status');root.append(status);}
      status.textContent=`${known().length} photographs in your selection.${stored?'':' This selection can only be kept for this visit.'}`;return;
    }
    const filter = e.target.closest('[data-filter-series]');
    if (!filter || !catalogue) return;
    const scope = listingScope();
    const series = filter.dataset.filterSeries;
    if (series === 'all') scope.delete('series');
    else scope.set('series', series);
    history.replaceState(history.state, '', scopedPath('/prints', scope));
    applyFilter(filter.closest('main'), scope, true);
  });
  window.addEventListener('storage',e=>{if(e.key===key){selected=read();sync();selectionPage(document.querySelector('main'));}});
  window.WardPrints={mount};
})();
