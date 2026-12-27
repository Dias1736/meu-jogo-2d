(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  // Renderização em resolução reduzida: o navegador amplia sem suavizar os pixels.
  canvas.width = 480; canvas.height = 270;
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(0.5, 0, 0, 0.5, 0, 0);
  const ui = {
    coins: document.getElementById('coins'),
    lives: document.getElementById('lives'),
    level: document.getElementById('level'),
    overlay: document.getElementById('overlay'),
    title: document.getElementById('overlay-title'),
    message: document.getElementById('overlay-text'),
    start: document.getElementById('start-btn')
  };

  const keys = { left:false, right:false, jump:false };
  let running = false, camera = 0, score = 0, lives = 3, collected = 0;
  let lastTime = 0, jumpQueued = false, worldWidth = 3400, soundEnabled = true, audioContext = null, elapsed = 0;
  const gravity = 1900;
  // Recursos gráficos externos ao código: SVGs leves guardados na pasta assets.
  const heroArt = new Image(); heroArt.src = 'assets/personagens/heroi.svg';
  const slimeArt = new Image(); slimeArt.src = 'assets/inimigos/slime.svg';
  const coinArt = new Image(); coinArt.src = 'assets/itens/moeda.svg';
  const player = { x:75, y:350, w:38, h:48, vx:0, vy:0, grounded:false, invulnerable:0, facing:1 };
  let platforms = [], coins = [], enemies = [], particles = [], goal = {x:3250,y:220,w:22,h:240};

  function buildWorld() {
    platforms = [
      {x:0,y:470,w:620,h:100},{x:700,y:470,w:440,h:100},{x:1220,y:470,w:520,h:100},
      {x:1820,y:470,w:420,h:100},{x:2320,y:470,w:470,h:100},{x:2860,y:470,w:540,h:100},
      {x:250,y:370,w:120,h:20},{x:470,y:305,w:120,h:20},{x:790,y:365,w:120,h:20},
      {x:1000,y:300,w:100,h:20},{x:1300,y:360,w:140,h:20},{x:1530,y:290,w:120,h:20},
      {x:1900,y:360,w:130,h:20},{x:2110,y:300,w:110,h:20},{x:2420,y:360,w:140,h:20},
      {x:2650,y:290,w:120,h:20},{x:2940,y:365,w:130,h:20}
    ];
    coins = [];
    [270,310,350,490,530,810,850,1020,1060,1320,1360,1550,1590,1920,1960,2130,2170,2440,2480,2670,2710,2960,3000].forEach((x,i)=>coins.push({x,y: i%3===0?315:i%3===1?260:320,taken:false,phase:i}));
    enemies = [560,900,1450,2020,2510,3020].map((x,i)=>({x,y:428,w:34,h:34,vx:i%2? -65:65,alive:true,home:x}));
  }
  buildWorld();

  function playTone(freq=520, duration=.09, type='sine') {
    if (!soundEnabled) return;
    try {
      audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
      if (audioContext.state === 'suspended') audioContext.resume();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = type;
      oscillator.frequency.value = freq;
      gain.gain.setValueAtTime(.045, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + duration);
      oscillator.connect(gain); gain.connect(audioContext.destination);
      oscillator.start(); oscillator.stop(audioContext.currentTime + duration);
    } catch (_) {}
  }
  const soundButton = document.getElementById('sound-btn');
  soundButton.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundButton.classList.toggle('muted', !soundEnabled);
    soundButton.textContent = soundEnabled ? '♫' : '♪';
    soundButton.title = soundEnabled ? 'Som ligado' : 'Som desligado';
    if (soundEnabled) playTone(660, .12);
  });

  function resetGame() {
    score=0; lives=3; collected=0; camera=0;
    player.x=75; player.y=350; player.vx=0; player.vy=0; player.invulnerable=0;
    buildWorld(); updateUI();
  }
  function updateUI(){ui.coins.textContent=String(collected);ui.lives.textContent=String(lives);ui.level.textContent='1';}

  function showOverlay(title, message, button) {
    ui.title.textContent=title; ui.message.textContent=message; ui.start.textContent=button;
    ui.overlay.classList.remove('hidden');
  }
  function hideOverlay(){ui.overlay.classList.add('hidden');}
  ui.start.addEventListener('click',()=>{if(ui.title.textContent==='FIM DE JOGO'||ui.title.textContent==='VOCÊ VENCEU!')resetGame();running=true;hideOverlay();lastTime=performance.now();requestAnimationFrame(loop);});

  function setKey(e,down) {
    const k=e.key.toLowerCase();
    if(['arrowleft','arrowright','arrowup',' ','a','d','w','escape'].includes(k)) e.preventDefault();
    if(k==='arrowleft'||k==='a')keys.left=down;
    if(k==='arrowright'||k==='d')keys.right=down;
    if((k===' '||k==='arrowup'||k==='w')&&down&&!keys.jump)jumpQueued=true;
    if(k===' '||k==='arrowup'||k==='w')keys.jump=down;
    if(k==='escape'&&down&&running){running=false;showOverlay('PAUSADO','Sua aventura está em pausa.','CONTINUAR');}
  }
  window.addEventListener('keydown',e=>setKey(e,true));
  window.addEventListener('keyup',e=>setKey(e,false));
  window.addEventListener('blur',()=>{keys.left=keys.right=keys.jump=false;});
  function bindHold(id,key){const el=document.getElementById(id);el.addEventListener('pointerdown',e=>{e.preventDefault();keys[key]=true;if(key==='jump')jumpQueued=true;});['pointerup','pointercancel','pointerleave'].forEach(ev=>el.addEventListener(ev,()=>keys[key]=false));}
  bindHold('left-btn','left');bindHold('right-btn','right');bindHold('jump-btn','jump');

  function rects(a,b){return a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;}
  function burst(x,y,color,count=8){for(let i=0;i<count;i++)particles.push({x,y,vx:(Math.random()-.5)*220,vy:-Math.random()*220,life:.55,color});}
  function hurt(){
    if(player.invulnerable>0)return;
    lives--;updateUI();player.invulnerable=1.5;player.vy=-440;player.vx=-player.facing*230;
    burst(player.x+player.w/2,player.y+player.h/2,'#ff7c68',12);
    if(lives<=0){running=false;showOverlay('FIM DE JOGO','As vidas acabaram. Tente novamente e chegue até a bandeira!','JOGAR DE NOVO');}
  }

  function update(dt) {
    elapsed += dt;
    const speed=270;
    player.vx=(keys.right?speed:0)-(keys.left?speed:0);
    if(player.vx!==0)player.facing=Math.sign(player.vx);
    if(jumpQueued&&player.grounded){player.vy=-690;player.grounded=false;burst(player.x+player.w/2,player.y+player.h,'#ffffff',4);playTone(360,.1,'triangle');}
    jumpQueued=false;
    player.vy+=gravity*dt;
    player.x+=player.vx*dt;
    player.x=Math.max(0,Math.min(worldWidth-player.w,player.x));
    const oldY=player.y;player.y+=player.vy*dt;player.grounded=false;
    for(const p of platforms){
      if(player.x+player.w>p.x&&player.x<p.x+p.w&&oldY+player.h<=p.y+5&&player.y+player.h>=p.y&&player.vy>=0){
        player.y=p.y-player.h;player.vy=0;player.grounded=true;
      }
    }
    if(player.y>H+100){hurt();player.y=350;player.x=Math.max(40,player.x-100);}
    if(player.invulnerable>0)player.invulnerable-=dt;

    for(const c of coins){if(!c.taken&&rects(player,{x:c.x-10,y:c.y-10,w:20,h:20})){c.taken=true;collected++;score+=10;updateUI();burst(c.x,c.y,'#ffd84f',9);playTone(760,.09);}}
    for(const en of enemies){
      if(!en.alive)continue;
      en.x+=en.vx*dt;
      if(Math.abs(en.x-en.home)>95)en.vx*=-1;
      if(rects(player,en)){
        if(player.vy>80&&player.y+player.h-en.y<23){en.alive=false;player.vy=-420;score+=50;burst(en.x+16,en.y,'#9ce36a',12);playTone(210,.12,'square');}
        else hurt();
      }
    }
    for(const p of particles){p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=500*dt;p.life-=dt;}
    particles=particles.filter(p=>p.life>0);
    camera=Math.max(0,Math.min(worldWidth-W,player.x-W*.36));
    if(rects(player,goal)){running=false;showOverlay('VOCÊ VENCEU!','Você chegou à bandeira! Moedas: '+collected+' · Pontuação: '+score,'JOGAR NOVAMENTE');}
  }

  function rounded(x,y,w,h,r,color){ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h));}
  function drawBackground(){
    // Céu em faixas de cor, nuvens em blocos e montanhas escalonadas.
    ctx.fillStyle='#68c9f2';ctx.fillRect(0,0,W,H);
    ctx.fillStyle='#8bdcf4';ctx.fillRect(0,0,W,145);
    ctx.fillStyle='#b9eff5';ctx.fillRect(0,145,W,115);
    // Sol quadrado estilo 16-bit.
    ctx.fillStyle='#f5a83d';ctx.fillRect(754,55,88,88);
    ctx.fillStyle='#ffe58a';ctx.fillRect(766,43,64,12);ctx.fillRect(766,143,64,12);
    ctx.fillRect(742,67,12,64);ctx.fillRect(842,67,12,64);
    ctx.fillStyle='#fff0ad';ctx.fillRect(778,67,40,64);
    // Nuvens em pixels.
    for(let i=0;i<8;i++){
      const x=((i*390-camera*.22+elapsed*5)%(W+180)+W+180)%(W+180)-80;
      const y=72+(i%3)*57;
      ctx.fillStyle='#eafcff';ctx.fillRect(Math.floor(x/12)*12,y,60,18);
      ctx.fillRect(Math.floor(x/12)*12+12,y-12,36,12);
      ctx.fillRect(Math.floor(x/12)*12+24,y+18,24,6);
      ctx.fillStyle='#b4e8f0';ctx.fillRect(Math.floor(x/12)*12,y+18,48,6);
    }
    // Montanhas em degraus, com duas camadas de profundidade.
    for(let i=0;i<9;i++){
      const x=i*150-camera*.38;
      const base=460, peak=265+(i%3)*35;
      ctx.fillStyle=i%2?'#5ba98b':'#4b9d82';
      for(let row=0;row<12;row++){
        const yy=peak+row*16;
        const half=20+row*12;
        ctx.fillRect(x+70-half,yy,half*2,16);
      }
      ctx.fillStyle='#a4d88a';
      ctx.fillRect(x+52,peak+65,24,12);
      ctx.fillRect(x+38,peak+77,48,12);
    }
    // Silhuetas de pinheiros no horizonte.
    for(let i=0;i<16;i++){
      const x=i*95-camera*.55;
      ctx.fillStyle='#347d70';ctx.fillRect(x+18,395,12,75);
      ctx.fillRect(x,365,48,22);ctx.fillRect(x+8,345,32,22);ctx.fillRect(x+15,327,18,20);
    }
  }
  function drawWorld(){
    ctx.save();ctx.translate(-camera,0);
    for(const p of platforms){
      rounded(p.x,p.y,p.w,p.h,7,'#9b6037');ctx.fillStyle='#58bd55';ctx.fillRect(p.x,p.y,p.w,12);
      ctx.fillStyle='#3f9d48';for(let x=p.x+8;x<p.x+p.w-5;x+=28)ctx.fillRect(x,p.y+13,13,5);
      ctx.fillStyle='#bd8150';for(let x=p.x+10;x<p.x+p.w-8;x+=55)ctx.fillRect(x,p.y+32,25,5);
    }
    // Bandeira de chegada
    ctx.fillStyle='#f4f7fb';ctx.fillRect(goal.x,goal.y,7,250);ctx.fillStyle='#ffdc4f';ctx.beginPath();ctx.moveTo(goal.x+7,goal.y+4);ctx.lineTo(goal.x+76,goal.y+25);ctx.lineTo(goal.x+7,goal.y+48);ctx.fill();
    // Moedas
    for(const c of coins)if(!c.taken){const wobble=Math.sin(performance.now()/180+c.phase)*3;ctx.save();ctx.translate(c.x,c.y);ctx.rotate(Math.sin(performance.now()/240+c.phase)*.12);if(coinArt.complete&&coinArt.naturalWidth){ctx.imageSmoothingEnabled=false;ctx.drawImage(coinArt,-12,-12-wobble,24,24+wobble*2);}else{ctx.fillStyle='#e99b1d';ctx.beginPath();ctx.ellipse(0,0,9,13+wobble,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#fff0a2';ctx.fillRect(-2,-7,3,12);}ctx.restore();}
    // Inimigos
    for(const e of enemies)if(e.alive){if(slimeArt.complete&&slimeArt.naturalWidth){ctx.imageSmoothingEnabled=false;ctx.drawImage(slimeArt,e.x-5,e.y-2,42,38);}else{rounded(e.x,e.y+8,e.w,e.h-8,12,'#7eae4b');ctx.fillStyle='#fff';ctx.fillRect(e.x+8,e.y+14,7,9);ctx.fillRect(e.x+21,e.y+14,7,9);}}
    // Personagem com arte SVG e espelhamento conforme a direção.
    const blink=player.invulnerable>0&&Math.floor(performance.now()/90)%2===0;
    if(!blink){
      ctx.save();
      if(player.facing<0){ctx.translate(player.x*2+player.w,0);ctx.scale(-1,1);ctx.translate(-player.x,0);}
      if(heroArt.complete&&heroArt.naturalWidth){ctx.imageSmoothingEnabled=false;ctx.drawImage(heroArt,player.x-2,player.y-9,42,63);}
      else{rounded(player.x+5,player.y+1,25,17,7,'#f4a46c');rounded(player.x+3,player.y+15,29,21,6,'#2568b5');}
      ctx.restore();
    }
    for(const p of particles){ctx.globalAlpha=Math.max(0,p.life/.55);ctx.fillStyle=p.color;ctx.fillRect(p.x,p.y,5,5);ctx.globalAlpha=1;}
    ctx.restore();
  }
  function drawHUD(){rounded( W-174,16,155,42,12,'#173d64cc');ctx.fillStyle='#fff';ctx.font='900 14px Nunito, sans-serif';ctx.fillText('PONTOS  '+score,W-158,43);}
  function render(){drawBackground();drawWorld();drawHUD();}
  function loop(now){if(!running)return;const dt=Math.min((now-lastTime)/1000,.033);lastTime=now;update(dt);render();if(running)requestAnimationFrame(loop);}
  render();
})();