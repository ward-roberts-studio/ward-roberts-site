(() => {
  'use strict';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const motionStyle = getComputedStyle(document.documentElement);
  const focusDuration = parseFloat(motionStyle.getPropertyValue('--soft-focus-duration')) || 2500;
  const focusEasing = motionStyle.getPropertyValue('--soft-focus-easing').trim() || 'ease-in-out';
  const focusBlur = motionStyle.getPropertyValue('--soft-focus-blur').trim() || 'blur(3.5px)';

  const pageFade = {duration: 900, easing: 'cubic-bezier(.36, .08, .32, 1)', blur: 'blur(6px)', opacity: .15};

  function fadeToFocus(element, {duration = focusDuration, delay = 0, easing = focusEasing, blur = focusBlur, opacity = 0} = {}) {
    const animation = element.animate([
      {opacity, filter: blur},
      {opacity: 1, filter: 'blur(0px)'}
    ], {duration, delay, easing, fill: 'backwards'});
    animation.id = 'ward-soft-focus';
    return animation;
  }
  const uiPalette = ['#8A829A','#907A80','#7F8FA6','#82908A','#85788E','#9A7F82','#788A99','#8C8178'];
  const uiColorKey = 'ward-roberts-ui-color';
  let uiColor = null;
  function readUiColor() {
    try {const value=sessionStorage.getItem(uiColorKey);return uiPalette.includes(value)?value:null;} catch (_) {return null;}
  }
  function rememberUiColor(value) {
    try {sessionStorage.setItem(uiColorKey,value);} catch (_) {}
  }
  function randomIndex(length) {
    if (globalThis.crypto?.getRandomValues) {const value=new Uint32Array(1);crypto.getRandomValues(value);return value[0]%length;}
    return Math.floor(Math.random()*length);
  }
  function applyUiColor(value) {
    uiColor=value;document.documentElement.style.setProperty('--ui-color',value);rememberUiColor(value);
  }
  function nextUiColor() {
    const choices=uiPalette.filter(value=>value!==uiColor);applyUiColor(choices[randomIndex(choices.length)]);
  }
  applyUiColor(readUiColor()||uiPalette[randomIndex(uiPalette.length)]);
  const pageCache = new Map();
  let main = document.querySelector('#main'), home = main.dataset.view === 'home' ? main : null;
  let homeY = 0, galleryCleanup = () => {}, activeFrame = null, navigating = false, homeFocus = null;
  let hlsPromise, pendingNavigation, activeTransition, pageScrollTimer;
  let homeScrollCleanup = () => {};
  const photoStates = new WeakMap();
  const photoObserver = new IntersectionObserver(entries => {
    for (const {target: img, isIntersecting} of entries) {
      const state = photoStates.get(img);
      if (!img.isConnected) {
        photoObserver.unobserve(img);
        continue;
      }
      state.visible = isIntersecting;
      revealPhoto(img, state);
    }
  }, {rootMargin: '64px 0px'});

  function revealPhoto(img, state) {
    if (!state.visible || !state.decoded || state.revealed) return;
    state.revealed = true;
    photoObserver.unobserve(img);
    img.classList.remove('is-loading');
    if (reduce.matches) return;

    fadeToFocus(img, {delay: state.openingDelay});
  }

  function observePhoto(img, openingDelay) {
    if (photoStates.has(img)) return;
    const state = {visible: false, decoded: false, revealed: false, openingDelay};
    photoStates.set(img, state);
    img.classList.add('is-loading');
    photoObserver.observe(img);
    const loaded = async () => {
      if (!img.naturalWidth) return;
      await img.decode().catch(() => {});
      state.decoded = true;
      revealPhoto(img, state);
    };
    const failed = () => {
      img.classList.remove('is-loading');
      photoObserver.unobserve(img);
    };
    if (img.complete) {
      if (img.naturalWidth) void loaded();
      else failed();
    } else {
      img.addEventListener('load', loaded, {once: true});
      img.addEventListener('error', failed, {once: true});
    }
  }

  function setupHomeScrollFocus(scope) {
    homeScrollCleanup();
    homeScrollCleanup = () => {};
    if (scope.dataset.view !== 'home' || reduce.matches || scope.dataset.homeScrollFocus === 'complete') return;

    const photos = Array.from(scope.querySelectorAll('.contact-sheet .tile img'));
    let highestFocus = Number(scope.style.getPropertyValue('--photo-focus'));
    let frame = 0;
    let readyFrame = 0;

    function markOpeningPhotos() {
      const viewport = window.innerHeight;
      const y = window.scrollY;
      const openingPhotos = photos.map(image => image.getBoundingClientRect().top + y < viewport);
      photos.forEach((image, index) => image.classList.toggle('home-intro-photo', openingPhotos[index]));
    }

    function updateFocus() {
      frame = 0;
      const distance = Math.min(210, window.innerHeight * .24);
      const progress = Math.max(0, Math.min(1, window.scrollY / distance));
      if (progress === 1) {
        scope.dataset.homeScrollFocus = 'complete';
        scope.style.removeProperty('--photo-focus');
        stopTracking();
        return;
      }
      const focus = progress * progress * (3 - 2 * progress);
      if (focus > highestFocus) {
        highestFocus = focus;
        scope.style.setProperty('--photo-focus', focus);
      }
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(updateFocus);
    }

    function resize() {
      markOpeningPhotos();
      schedule();
    }

    function stopTracking() {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(readyFrame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', resize);
    }

    scope.dataset.homeScrollFocus = 'initial';
    markOpeningPhotos();
    updateFocus();
    if (scope.dataset.homeScrollFocus === 'complete') return;

    // Establish the opening image styles before easing changes from scroll.
    readyFrame = requestAnimationFrame(() => {
      readyFrame = requestAnimationFrame(() => { scope.dataset.homeScrollFocus = 'active'; });
    });
    window.addEventListener('scroll', schedule, {passive: true});
    window.addEventListener('resize', resize, {passive: true});
    homeScrollCleanup = stopTracking;
  }

  function setupOpeningFade(scope) {
    if (scope.dataset.view === 'home' || reduce.matches) return;
    const images = scope.querySelectorAll('.series-index img, .gallery .frame img, .print-card img, .print-artwork img, .selection-artwork img');
    const inView = Array.from(images).filter(img => {
      const box = img.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && box.right > 0 && box.left < innerWidth
        && box.bottom > 0 && box.top < innerHeight;
    });
    if (!inView.length || scope.classList.contains('is-video')) {
      fadeToFocus(scope, pageFade);
      return;
    }
    inView.forEach((img, index) => observePhoto(img, Math.min(index * 22, 132)));
  }

  function setupHomeVideos(scope){
    if(scope.dataset.view!=='home')return;
    const videos=Array.from(scope.querySelectorAll('.tile-video video'));
    const prepare=async video=>{
      if(video.dataset.ready)return;
      if(video.dataset.format==='hls'&&!video.canPlayType('application/vnd.apple.mpegurl')){
        const Hls=await loadHls();
        if(!Hls.isSupported())return;
        const hls=new Hls({autoStartLoad:false,maxBufferLength:20,maxMaxBufferLength:40});
        video._wardHomeHls=hls;hls.loadSource(video.dataset.src);hls.attachMedia(video);
      }else{video.src=video.dataset.src;video.load();}
      video.dataset.ready='true';
    };
    videos.forEach(video=>{
      if(video.dataset.homeReady)return;
      video.dataset.homeReady='true';
      const label=video.getAttribute('aria-label')||'film';
      const setState=playing=>{
        video.closest('.tile-video')?.classList.toggle('is-playing',playing);
        video.setAttribute('aria-label',`${playing?'Pause':'Play'} ${label.replace(/^(Play|Pause)\s+/,'')}`);
      };
      const toggle=async()=>{
        if(video.paused){await prepare(video);await video.play().catch(()=>{});}
        else video.pause();
      };
      void prepare(video);
      video.addEventListener('play',()=>{
        video._wardHomeHls?.startLoad();
        for(const other of videos)if(other!==video&&!other.paused)other.pause();
        setState(true);
      });
      video.addEventListener('pause',()=>setState(false));
      video.addEventListener('click',()=>void toggle());
      video.addEventListener('keydown',event=>{
        if(event.key==='Enter'||event.key===' '){event.preventDefault();void toggle();}
      });
      setState(false);
    });
    if(!scope.dataset.homeVideoVisibility){scope.dataset.homeVideoVisibility='true';document.addEventListener('visibilitychange',()=>{if(document.hidden)for(const video of videos)if(!video.paused)video.pause();});}
  }
  reduce.addEventListener('change', () => {
    setupHomeScrollFocus(main);
    if (reduce.matches) {
      activeTransition?.skipTransition();
      for (const animation of document.getAnimations()) {
        if (animation.id === 'ward-soft-focus') animation.finish();
      }
    }
  });
  const pageLoads = new Map();
  let renderedUrl = location.href;
  const pathOf = u => u.pathname.replace(/\/$/, '') || '/';
  history.scrollRestoration = 'manual';
  if (!history.state?.portfolio) history.replaceState({portfolio:true, position:0}, '', location.href);
  let position = history.state.position || 0;
  let pageState = {...history.state};
  const visitStates = new Map([[position, pageState]]);
  const escapeSelector = s => CSS.escape(s);
  function savePosition() {
    const state = {...pageState, portfolio:true, position, scrollY:window.scrollY};
    if (activeFrame) state.image = activeFrame.dataset.id;
    if (main.dataset.view === 'home') homeY = window.scrollY;
    pageState = state;visitStates.set(position,state);
    // A popstate already points at a different entry; never overwrite it.
    if (history.state?.position === position) history.replaceState(state, '', location.href);
  }
  function loadHls() {
    if (!hlsPromise) hlsPromise = new Promise((resolve,reject) => {
      const s = document.createElement('script');s.src='/vendor/hls.light.min.js';s.onload=()=>resolve(window.Hls);s.onerror=()=>{hlsPromise=null;reject(new Error('Video player unavailable'));};document.head.append(s);
    });
    return hlsPromise;
  }
  function setupGallery(initialId) {
    const rail = main.querySelector('.gallery');
    document.body.classList.toggle('is-gallery', !!rail);
    document.body.classList.toggle('is-fullscreen', main.dataset.view === 'fullscreen');
    activeFrame = null;
    if (!rail) return;
    if (pageState.returnToSeries) {
      const close = main.querySelector('[data-close]');
      close?.setAttribute('href', '/series');
      close?.setAttribute('aria-label', 'Return to series');
    }
    const frames = Array.from(rail.querySelectorAll('.frame'));
    const videos = Array.from(rail.querySelectorAll('video'));
    const controller = new AbortController(), signal=controller.signal;
    const players = new Map();
    let current=0, requestedIndex=null, disposed=false, scrollTick=0, wheelAnimation=0, inertia=0, target=0, dragging=null, suppressClick=false, saveTimer, settleTimer;
    let centers=[], measuredWidth=0, measuredHeight=0;
    let footerArtwork;
    const compactGallery = matchMedia('(max-width: 700px)');
    const preparations=new Map(), automaticPauses=new WeakSet();
    const counter=main.querySelector('.counter'), previous=main.querySelector('[data-step="-1"]'), next=main.querySelector('[data-step="1"]');
    const on = (element,type,fn,opts={}) => element.addEventListener(type,fn,{...opts,signal});
    const loopTogether = main.dataset.path === '/work/untitled-series';
    const shouldPlay = video => loopTogether || activeFrame === video.closest('.frame');
    const filmControls = new Map();
    function setupFilmControls(video) {
      const media = document.createElement('div');
      media.className = 'film-media';
      video.before(media);
      media.append(video);

      const controls = document.createElement('div');
      controls.className = 'film-controls';
      controls.setAttribute('role', 'group');
      controls.setAttribute('aria-label', video.getAttribute('aria-label') + ' playback');
      controls.innerHTML = '<button type="button">play</button>';
      const playButton = controls.firstElementChild;
      on(playButton, 'click', () => togglePlayback(video));

      let soundButton;
      if (video.dataset.sound !== 'off') {
        soundButton = document.createElement('button');
        soundButton.type = 'button';
        on(soundButton, 'click', () => { video.muted = !video.muted; });
        controls.append(soundButton);
      }

      const fullscreenButton = document.createElement('button');
      fullscreenButton.type = 'button';
      fullscreenButton.className = 'film-fullscreen';
      fullscreenButton.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="square" aria-hidden="true"><path/></svg>';
      const fullscreenIcon = fullscreenButton.querySelector('path');
      function updateFullscreenButton() {
        const expanded = document.fullscreenElement === media || media.classList.contains('is-film-expanded');
        fullscreenButton.setAttribute('aria-label', expanded ? 'Exit fullscreen' : 'Fullscreen');
        fullscreenIcon.setAttribute('d', expanded
          ? 'M3 8h5V3m13 5h-5V3M3 16h5v5m13-5h-5v5'
          : 'M8 3H3v5m13-5h5v5M8 21H3v-5m13 5h5v-5');
      }
      on(fullscreenButton, 'click', async () => {
        if (document.fullscreenElement === media) {
          await document.exitFullscreen().catch(() => {});
        } else if (media.classList.contains('is-film-expanded')) {
          media.classList.remove('is-film-expanded');
          updateFullscreenButton();
        } else if (document.fullscreenEnabled && media.requestFullscreen) {
          try {
            await media.requestFullscreen();
            return;
          } catch (_) {
            if (disposed) return;
          }
          media.classList.add('is-film-expanded');
          updateFullscreenButton();
        } else {
          media.classList.add('is-film-expanded');
          updateFullscreenButton();
        }
      });
      on(document, 'keydown', event => {
        if (event.key !== 'Escape' || !media.classList.contains('is-film-expanded')) return;
        event.preventDefault();
        media.classList.remove('is-film-expanded');
        updateFullscreenButton();
        fullscreenButton.focus({preventScroll:true});
      });
      on(media, 'fullscreenchange', updateFullscreenButton);
      updateFullscreenButton();
      controls.append(fullscreenButton);

      function updateControls() {
        playButton.textContent = video.paused ? 'play' : 'pause';
        if (soundButton) soundButton.textContent = video.muted ? 'unmute' : 'mute';
      }
      media.append(controls);
      filmControls.set(video, controls);
      updateControls();
      for (const event of ['play', 'pause', 'volumechange', 'ended']) on(video, event, updateControls);
    }
    async function togglePlayback(video) {
      if (!shouldPlay(video)) return;
      if (!video.paused) {
        video.dataset.userPaused = 'true';
        video.pause();
        return;
      }
      video.dataset.userPaused = 'false';
      await prepareVideo(video);
      if (!disposed && shouldPlay(video) && video.dataset.userPaused !== 'true') {
        await video.play().catch(() => {});
      }
    }
    const maxScroll = () => rail.scrollWidth-rail.clientWidth;
    const clamp = n => Math.max(0,Math.min(maxScroll(),n));
    const measure = () => {measuredWidth=rail.clientWidth;measuredHeight=rail.clientHeight;centers=frames.map(frame=>frame.offsetLeft+frame.offsetWidth/2);};
    const center = i => centers[i]-measuredWidth/2;
    function positionFooter() {
      if (!compactGallery.matches || !footerArtwork) return;
      const stageBottom = rail.getBoundingClientRect().bottom;
      const artworkBottom = footerArtwork.getBoundingClientRect().bottom;
      // Use the active image or film toolbar's bottom without resizing the horizontal track.
      main.style.setProperty('--gallery-footer-inset', `${Math.max(0, Math.round(stageBottom - artworkBottom - 10))}px`);
    }
    const resizeObserver = new ResizeObserver(() => {
      if (disposed) return;
      update();
      positionFooter();
    });
    resizeObserver.observe(rail);
    function stopMotion(){cancelAnimationFrame(wheelAnimation);cancelAnimationFrame(inertia);wheelAnimation=inertia=0;requestedIndex=null;clearTimeout(settleTimer);rail.scrollTo({left:rail.scrollLeft,behavior:'instant'});target=rail.scrollLeft;}
    function promote(frame) {
      const img=frame?.querySelector('img');
      if (!img || !img.dataset.srcset) return;
      // Recompute this after rotation too: full-height artwork can exceed the viewport.
      img.sizes=`${Math.ceil(frame.clientWidth)}px`;
      if (img.dataset.full) {
        img.srcset=img.dataset.srcset;img.src=img.dataset.full;delete img.dataset.full;
      }
    }
    function pauseVideo(video) {
      if(!video.paused){automaticPauses.add(video);video.pause();}
    }
    function prepareVideo(video) {
      if(video.dataset.ready)return Promise.resolve();
      if(preparations.has(video))return preparations.get(video);
      const preparation=(async()=>{
        try {
          if (video.dataset.format==='hls' && !video.canPlayType('application/vnd.apple.mpegurl')) {
            const Hls=await loadHls();if(disposed)return;
            if (!Hls.isSupported()) throw new Error('Video unavailable');
            const hls=new Hls({autoStartLoad:false,maxBufferLength:20,maxMaxBufferLength:40});players.set(video,hls);
            hls.on(Hls.Events.ERROR,(_,data)=>{if(data.fatal&&!disposed)video.closest('.frame').querySelector('.video-error').hidden=false;});
            hls.on(Hls.Events.MANIFEST_PARSED,()=>{if(!disposed&&shouldPlay(video)){hls.startLoad();if(!document.hidden&&!reduce.matches&&video.dataset.userPaused!=='true')video.play().catch(()=>{});}});
            hls.loadSource(video.dataset.src);hls.attachMedia(video);
          } else {video.src=video.dataset.src;video.load();}
          video.dataset.ready='true';
        } catch (_) {if(!disposed)video.closest('.frame').querySelector('.video-error').hidden=false;}
      })();
      preparations.set(video,preparation);
      return preparation.finally(()=>preparations.delete(video));
    }
    function syncVideos() {
      for(const video of videos) {
        const selected=shouldPlay(video);
        filmControls.get(video).classList.toggle('is-inactive', !selected);
        const player=players.get(video);
        if (!selected || document.hidden) {pauseVideo(video);if(player)player.stopLoad();}
        else {
          prepareVideo(video).then(()=>{
            if(disposed||!shouldPlay(video)||document.hidden)return;
            const p=players.get(video);if(p)p.startLoad();
            if(!reduce.matches && video.dataset.userPaused!=='true')video.play().catch(()=>{});
          });
        }
      }
    }
    function update() {
      scrollTick=0;if(disposed)return;
      if(measuredWidth!==rail.clientWidth||measuredHeight!==rail.clientHeight){
        stopMotion();measure();rail.scrollTo({left:center(current),behavior:'instant'});
        frames.filter(f=>!f.querySelector('img')?.dataset.full).forEach(promote);
      }
      const middle=rail.scrollLeft+measuredWidth/2;
      let low=0,high=centers.length-1;
      while(low<high){const mid=(low+high)>>1;if(centers[mid]<middle)low=mid+1;else high=mid;}
      const closest=rail.scrollLeft<=1?0:rail.scrollLeft>=maxScroll()-1?frames.length-1:low>0&&Math.abs(centers[low-1]-middle)<Math.abs(centers[low]-middle)?low-1:low;
      const changed=current!==closest||activeFrame===null;current=closest;activeFrame=frames[current];
      if(changed){
        main.classList.toggle('is-video',!!activeFrame.querySelector('video'));
        if (main.dataset.view === 'gallery') {
          if (footerArtwork) resizeObserver.unobserve(footerArtwork);
          footerArtwork = activeFrame.querySelector('.film-media, img');
          if (footerArtwork) resizeObserver.observe(footerArtwork);
          positionFooter();
        }
        main.dataset.activeArtwork=activeFrame.dataset.id;
        document.dispatchEvent(new CustomEvent('ward:active-artwork',{detail:{id:activeFrame.dataset.id,series:activeFrame.dataset.project}}));
        if(counter)counter.textContent=`${String(current+1).padStart(2,'0')} / ${String(frames.length).padStart(2,'0')}`;
        promote(activeFrame);syncVideos();
        clearTimeout(saveTimer);saveTimer=setTimeout(()=>{if(!disposed)savePosition();},160);
      }
      if(previous)previous.disabled=(requestedIndex??current)===0;
      if(next)next.disabled=(requestedIndex??current)===frames.length-1;
    }
    function go(i) {
      stopMotion();i=Math.max(0,Math.min(frames.length-1,i));requestedIndex=i;promote(frames[i]);
      rail.scrollTo({left:center(i),behavior:reduce.matches?'instant':'smooth'});
      if(previous)previous.disabled=i===0;
      if(next)next.disabled=i===frames.length-1;
      clearTimeout(settleTimer);settleTimer=setTimeout(()=>{requestedIndex=null;update();},900);
    }
    const nearby=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){promote(entry.target);nearby.unobserve(entry.target);}},{root:rail,rootMargin:'0px 80% 0px 80%'});
    frames.forEach(f=>nearby.observe(f));
    for (const video of videos) setupFilmControls(video);
    measure();
    const entryId=initialId||main.dataset.entryImage;
    const chosen=Math.max(0,frames.findIndex(f=>f.dataset.id===entryId));promote(frames[chosen]);
    current=chosen;rail.scrollLeft=center(chosen);update();
    on(rail,'scroll',()=>{if(!scrollTick)scrollTick=requestAnimationFrame(update);},{passive:true});
    on(rail,'wheel',event=>{
      if(event.ctrlKey)return;
      const horizontal=event.shiftKey?event.deltaY:event.deltaX;
      if(!event.shiftKey&&Math.abs(horizontal)<Math.abs(event.deltaY))return;
      event.preventDefault();cancelAnimationFrame(inertia);
      const delta=horizontal*(event.deltaMode===1?22:event.deltaMode===2?rail.clientWidth:1);
      if(reduce.matches || (Math.abs(delta)<50 && event.deltaMode===0)){stopMotion();rail.scrollLeft+=delta;return;}
      target=clamp((wheelAnimation?target:rail.scrollLeft)+delta);
      if(!wheelAnimation){const tick=()=>{const d=target-rail.scrollLeft;rail.scrollLeft+=d*.25;if(Math.abs(d)>.6)wheelAnimation=requestAnimationFrame(tick);else {rail.scrollLeft=target;wheelAnimation=0;}};wheelAnimation=requestAnimationFrame(tick);}
    },{passive:false});
    on(rail,'pointerdown',event=>{
      if(event.pointerType!=='mouse')stopMotion();
      if(event.pointerType!=='mouse'||event.button!==0||event.target.closest('video,button,a'))return;
      stopMotion();dragging={id:event.pointerId,x:event.clientX,start:event.clientX,left:rail.scrollLeft,t:event.timeStamp,v:0,moved:false};
    });
    on(rail,'pointermove',event=>{
      if(!dragging||event.pointerId!==dragging.id)return;
      const dx=event.clientX-dragging.start;
      if(!dragging.moved && Math.abs(dx)>5){dragging.moved=true;rail.setPointerCapture(event.pointerId);rail.classList.add('dragging');}
      if(!dragging.moved)return;
      event.preventDefault();rail.scrollLeft=dragging.left-dx;
      dragging.v=(dragging.x-event.clientX)/Math.max(1,event.timeStamp-dragging.t)*16;dragging.x=event.clientX;dragging.t=event.timeStamp;
    });
    const endDrag=event=>{
      if(!dragging||dragging.id!==event.pointerId)return;
      const d=dragging;dragging=null;rail.classList.remove('dragging');
      if(rail.hasPointerCapture(event.pointerId))rail.releasePointerCapture(event.pointerId);
      if(d.moved){suppressClick=true;setTimeout(()=>{suppressClick=false;},0);}
      if(d.moved&&!reduce.matches&&event.type==='pointerup'&&event.timeStamp-d.t<90){let velocity=Math.max(-40,Math.min(40,d.v));const glide=()=>{rail.scrollLeft+=velocity;velocity*=.90;if(Math.abs(velocity)>.4)inertia=requestAnimationFrame(glide);};inertia=requestAnimationFrame(glide);}
    };
    on(window,'pointerup',endDrag);on(window,'pointercancel',endDrag);
    on(rail,'click',event=>{if(suppressClick){event.preventDefault();event.stopPropagation();}},{capture:true});
    on(document,'keydown',event=>{
      if(document.fullscreenElement||event.defaultPrevented||main.querySelector('.is-film-expanded')||event.altKey||event.metaKey||event.ctrlKey||event.target.closest('input,textarea,select,video'))return;
      if(['ArrowRight','ArrowLeft','Home','End'].includes(event.key)){event.preventDefault();go(event.key==='Home'?0:event.key==='End'?frames.length-1:(requestedIndex??current)+(event.key==='ArrowRight'?1:-1));}
      if(event.key==='Escape'){event.preventDefault();if(pageState.returnToSeries) history.back();else navigate('/');}
    });
    main.querySelectorAll('[data-step]').forEach(button=>on(button,'click',()=>go((requestedIndex??current)+Number(button.dataset.step))));
    for(const link of main.querySelectorAll('[data-gallery-jump]')){
      const index=frames.findIndex(frame=>frame.dataset.id===link.dataset.galleryJump);
      if(index<0)continue;
      on(link,'click',event=>{
        if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
        event.preventDefault();
        go(index);
      });
    }
    videos.forEach(video=>{
      on(video,'click',()=>togglePlayback(video));
      on(video,'play',()=>{video.dataset.userPaused='false';players.get(video)?.startLoad();if(!loopTogether)for(const other of videos)if(other!==video)pauseVideo(other);});
      on(video,'pause',()=>{if(automaticPauses.has(video)){automaticPauses.delete(video);return;}if(shouldPlay(video)&&!document.hidden)video.dataset.userPaused='true';});
      on(video,'error',()=>{video.closest('.frame').querySelector('.video-error').hidden=false;});
      on(video.closest('.frame').querySelector('[data-retry]'),'click',()=>{delete video.dataset.ready;video.closest('.frame').querySelector('.video-error').hidden=true;const player=players.get(video);if(player){player.destroy();players.delete(video);}video.dataset.userPaused='false';prepareVideo(video).then(()=>{if(!disposed)video.play().catch(()=>{});});});
    });
    on(document,'visibilitychange',syncVideos);
    on(reduce,'change',()=>{stopMotion();if(reduce.matches)videos.forEach(pauseVideo);else syncVideos();});
    galleryCleanup=()=>{disposed=true;controller.abort();nearby.disconnect();resizeObserver.disconnect();stopMotion();clearTimeout(saveTimer);cancelAnimationFrame(scrollTick);for(const v of videos){v.pause();v.removeAttribute('src');v.load();}for(const h of players.values())h.destroy();};
  }
  async function getPage(path) {
    if(pageCache.has(path))return pageCache.get(path);
    if(pageLoads.has(path))return pageLoads.get(path);
    const task=(async()=>{
      const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
      try{
        const response=await fetch(path==='/' ? '/' : path+'/',{signal:controller.signal});
        if(!response.ok)throw new Error('Page unavailable');
        const doc=new DOMParser().parseFromString(await response.text(),'text/html');
        if(!doc.querySelector('#main'))throw new Error('Page unavailable');
        pageCache.set(path,doc);
        if(pageCache.size>12)pageCache.delete(pageCache.keys().next().value);
        return doc;
      }finally{clearTimeout(timeout);pageLoads.delete(path);}
    })();pageLoads.set(path,task);return task;
  }
  function replaceMetadata(doc) {
    document.title=doc.title;
    for(const selector of ['meta[name="description"]','meta[name="robots"]','link[rel="canonical"]','meta[property^="og:"]','meta[name^="twitter:"]','script[type="application/ld+json"][data-page-schema]','script[data-product-schema]']){
      document.head.querySelectorAll(selector).forEach(el=>el.remove());doc.head.querySelectorAll(selector).forEach(el=>document.head.append(el.cloneNode(true)));
    }
  }
  function syncHeader(doc) {
    const series = document.querySelector('.header [data-series-nav]');
    const nextSeries = doc.querySelector('.header [data-series-nav]');
    if (series && nextSeries && series.tagName !== nextSeries.tagName) {
      series.replaceWith(nextSeries.cloneNode(true));
    }
    if (main.dataset.view === 'home') {
      const toggle = document.querySelector('.home-series-toggle');
      toggle?.setAttribute('aria-expanded', String(main.querySelector('.home-series-menu').classList.contains('is-open')));
    }
    const current=document.querySelector('.header .view-all-icon');
    const next=doc.querySelector('.header .view-all-icon');
    if(!current||!next)return;
    current.setAttribute('href',next.getAttribute('href'));
    current.setAttribute('aria-label',next.getAttribute('aria-label'));
    current.innerHTML=next.innerHTML;
  }
  function syncActiveSection() {
    const {view} = main.dataset;
    const activePath = {
      series: '/series',
      gallery: pageState.returnToSeries ? '/series' : undefined,
      prints: '/prints',
      print: '/prints',
      selection: '/prints',
      info: '/info'
    }[view];
    const currentPath = pathOf(new URL(location.href));
    for (const link of document.querySelectorAll('.header .nav > a[data-nav]')) {
      const path = link.getAttribute('href');
      if (path === activePath) {
        link.setAttribute('aria-current', path === currentPath ? 'page' : 'location');
      } else {
        link.removeAttribute('aria-current');
      }
    }
  }
  async function navigate(to, {pop=false,state=null,source=null}={}) {
    const url=new URL(to,location.href),path=pathOf(url);
    if(navigating){pendingNavigation={to:url.href,options:{pop,state,source}};activeTransition?.skipTransition();return;}
    if(!pop&&path===pathOf(new URL(renderedUrl))&&url.search===location.search){if(path==='/')window.scrollTo({top:0,behavior:reduce.matches?'instant':'smooth'});return;}
    navigating=true;clearTimeout(pageScrollTimer);savePosition();
    if(main.dataset.view==='home'){home=main;homeFocus=source?.dataset.id||homeFocus;}
    const oldMain=main;
    const fromSeries = oldMain.dataset.view === 'series' && path.startsWith('/work/');
    if (fromSeries && source?.dataset.id) {
      document.dispatchEvent(new CustomEvent('ward:state', {detail: {seriesFocus: source.dataset.id}}));
    }
    try {
      const doc=await getPage(path);
      if(pendingNavigation)return;
      state=pop?(visitStates.get(state?.position)||state):null;
      let selected=state?.image||url.searchParams.get('image');
      if(!selected&&activeFrame&&doc.querySelector(`.frame[data-id="${escapeSelector(activeFrame.dataset.id)}"]`))selected=activeFrame.dataset.id;
      const nextMain=path==='/'&&home?home:doc.querySelector('#main').cloneNode(true);
      // Keep the old view in place briefly while the destination's first images decode.
      const entryImage = selected || nextMain.dataset.entryImage;
      const leadFrame = nextMain.querySelector(entryImage ? `.frame[data-id="${escapeSelector(entryImage)}"] img` : '.frame img');
      const previews = leadFrame ? [leadFrame] : Array.from(
        nextMain.querySelectorAll('.contact-sheet .tile img, .series-index img, .print-card img, .print-detail img')
      ).slice(0, 6);
      if (previews.length) {
        await Promise.race([
          Promise.allSettled(previews.map(img => {
            img.loading = 'eager';
            return img.decode();
          })),
          new Promise(resolve => setTimeout(resolve, 210))
        ]);
      }
      if (pendingNavigation) return;
      const swap=()=>{
        nextUiColor();
        galleryCleanup();galleryCleanup=()=>{};
        if(!pop){position++;pageState={portfolio:true,position,scrollY:path==='/'?homeY:0,image:selected,returnToSeries:fromSeries};history.pushState(pageState,'',url.pathname+url.search);}
        else {position=state?.position||0;pageState=state||{portfolio:true,position};history.replaceState(pageState,'',url.pathname+url.search);}
        renderedUrl=url.href;visitStates.set(position,pageState);
        main=nextMain;oldMain.replaceWith(main);replaceMetadata(doc);syncHeader(doc);syncActiveSection();setupGallery(selected);setupHomeVideos(main);window.WardPrints?.mount(main);
        window.scrollTo({top:pageState.scrollY??0,behavior:'instant'});
        setupHomeScrollFocus(main);
        if(main.querySelector('.gallery'))main.querySelector('.gallery').focus({preventScroll:true});
        else if(path==='/'&&homeFocus)main.querySelector(`[data-id="${escapeSelector(homeFocus)}"]`)?.focus({preventScroll:true});
        else if(path==='/series' && pageState.seriesFocus) main.querySelector(`[data-id="${escapeSelector(pageState.seriesFocus)}"]`)?.focus({preventScroll:true});
        else main.focus({preventScroll:true});
        document.querySelector('#route-status').textContent=doc.title;
      };
      if (document.startViewTransition && !reduce.matches) {
        const transition = document.startViewTransition(swap);
        activeTransition = transition;
        const deadline = setTimeout(() => transition.skipTransition(), 1500);
        try {
          await transition.finished;
        } finally {
          clearTimeout(deadline);
          activeTransition = null;
        }
      } else {
        swap();
        if (!reduce.matches) {
          const fade = fadeToFocus(main, pageFade);
          activeTransition = {skipTransition: () => fade.finish()};
          try {
            await fade.finished;
          } finally {
            activeTransition = null;
          }
        }
      }
    } catch (_) {
      if (!pendingNavigation) location.assign(url.href);
    } finally {
      navigating=false;
      if(pendingNavigation){const queued=pendingNavigation;pendingNavigation=null;void navigate(queued.to,queued.options);}
    }
  }
  function prefetch(event){
    const link=event.target.closest?.('a[data-nav]');
    if(!link||navigator.connection?.saveData)return;
    const url=new URL(link.href);if(url.origin===location.origin&&pathOf(url)!==pathOf(new URL(renderedUrl)))getPage(pathOf(url)).catch(()=>{});
  }
  document.addEventListener('pointerover',prefetch,{passive:true});
  document.addEventListener('focusin',prefetch);
  document.addEventListener('touchstart',prefetch,{passive:true});
  document.addEventListener('click',event=>{
    const seriesToggle = event.target.closest('.home-series-toggle');
    if (seriesToggle) {
      const menu = main.querySelector('.home-series-menu');
      const open = menu.classList.toggle('is-open');
      menu.querySelector('.contact-reveal').inert = !open;
      seriesToggle.setAttribute('aria-expanded', String(open));
      return;
    }
    const category = event.target.closest('[data-home-category]');
    if (category) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      const selected = category.dataset.homeCategory;
      for (const option of main.querySelectorAll('[data-home-category]')) {
        option.setAttribute('aria-current', String(option === category));
      }
      const sheet = main.querySelector('[data-category-map]');
      const categories = new Map(sheet.dataset.categoryMap.split(' ').map(entry => entry.split(':')));
      for (const tile of sheet.querySelectorAll('.tile')) {
        const slug = new URL(tile.href).pathname.split('/').filter(Boolean).at(-1);
        tile.hidden = selected !== '-1' && !categories.get(slug)?.includes(selected);
        if (tile.hidden) tile.querySelector('video')?.pause();
      }
      return;
    }
    const moreInfo = event.target.closest('.info-jumps a');
    if (moreInfo && !event.defaultPrevented && event.button === 0 &&
        !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      const details = document.getElementById(moreInfo.hash.slice(1));
      if (details) {
        event.preventDefault();
        details.focus({preventScroll:true});
        details.scrollIntoView({behavior:reduce.matches ? 'instant' : 'smooth'});
      }
      return;
    }
    const contactOpen=event.target.closest('[data-contact-open]');
    if(contactOpen){
      const section=contactOpen.closest('.contact-section');
      section.classList.add('is-open');contactOpen.setAttribute('aria-expanded','true');
      section.querySelector('input')?.focus({preventScroll:true});return;
    }
    const link=event.target.closest('a[data-nav]');if(!link||link.hasAttribute('download')||link.target==='_blank'||new URL(link.href).origin!==location.origin||event.defaultPrevented||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.button!==0)return;
    event.preventDefault();
    if (link.matches('[data-close]') && pageState.returnToSeries) history.back();
    else navigate(link.href,{source:link});
  });
  document.addEventListener('input',event=>{
    const field=event.target;if(field.matches('.contact-form textarea')){field.style.height='auto';field.style.height=Math.min(field.scrollHeight,220)+'px';}
  });
  document.addEventListener('ward:state',event=>{
    pageState={...pageState,...event.detail};visitStates.set(position,pageState);
    if(history.state?.position===position)history.replaceState({...history.state,...event.detail},'',location.href);
  });
  document.addEventListener('submit',async event=>{
    const form=event.target.closest('form[data-endpoint]');if(!form)return;
    event.preventDefault();if(form.getAttribute('aria-busy')==='true')return;
    const button=form.querySelector('button[type="submit"]'),status=form.parentElement.querySelector('[data-form-status]');
    const data=Object.fromEntries(new FormData(form));const isKit=form.dataset.endpoint.indexOf('kit.com')>-1;button.disabled=true;form.setAttribute('aria-busy','true');status.textContent='';
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
    try{
      if(data.website){form.reset();form.hidden=true;status.textContent=form.dataset.success;return;}delete data.website;const response=await fetch(form.dataset.endpoint,isKit?{method:'POST',headers:{'accept':'application/json'},body:(()=>{const f=new FormData();Object.keys(data).forEach(k=>f.append(k,data[k]));return f;})(),signal:controller.signal}:{method:'POST',headers:{'content-type':'application/json','accept':'application/json'},body:JSON.stringify(data),signal:controller.signal});
      const result=await response.json().catch(()=>({}));
      if(!response.ok||!(result.ok===true||result.success===true||result.status==='success'||(isKit&&!result.errors&&!result.error)))throw new Error(result.error||'Please try again.');
      form.reset();form.hidden=true;status.textContent=form.dataset.success;status.tabIndex=-1;status.focus({preventScroll:true});
    }catch(error){status.textContent=error.name==='AbortError'?'The connection took too long. Please try again.':error instanceof TypeError?'Please check your connection and try again.':error.message||'Please try again.';button.disabled=false;}
    finally{clearTimeout(timeout);form.removeAttribute('aria-busy');}
  });
  window.addEventListener('popstate',event=>navigate(location.href,{pop:true,state:event.state}));
  const pageQuery = new URLSearchParams(location.search);
  setupGallery(history.state?.image || pageQuery.get('image'));
  syncActiveSection();
  if(history.state?.scrollY)window.scrollTo(0,history.state.scrollY);
  const openingView = main;
  const printsMounted = window.WardPrints?.mount(openingView);
  const filteredPrints = openingView.dataset.view === 'prints' && pageQuery.has('series');
  if (printsMounted && (filteredPrints || openingView.dataset.view === 'selection')) {
    void printsMounted.then(() => {
      if (openingView === main) setupOpeningFade(openingView);
    });
  } else {
    setupOpeningFade(openingView);
  }
  setupHomeScrollFocus(openingView);
  setupHomeVideos(openingView);
  window.addEventListener('scroll',()=>{if(!navigating){clearTimeout(pageScrollTimer);pageScrollTimer=setTimeout(savePosition,100);}},{passive:true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)savePosition();});
  window.addEventListener('pagehide',savePosition);
})();
