const paths = {
  gem:'M3 9l4-5h10l4 5-9 12L3 9Zm0 0h18M9 9l3-5 3 5-3 12z',
  help:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9.4 9a2.7 2.7 0 1 1 4.5 2c-1.6 1.1-1.9 1.5-1.9 2.8M12 16.8v.1',
  plus:'M12 5v14M5 12h14', close:'M6 6l12 12M6 18 18 6',
  qr:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h2v3h-2v4M21 14v2M19 19h2v2h-3',
  wifi:'M2 8a16 16 0 0 1 20 0M5 11.6a11 11 0 0 1 14 0M8.5 15a5.4 5.4 0 0 1 7 0M12 18.5h.02',
  phone:'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM11 18.5h2',
  music:'M9 17V5l11-2v12M9 17a3.3 2.7 0 1 1-6.6 0 3.3 2.7 0 1 1 6.6 0ZM20 15a3.3 2.7 0 1 1-6.6 0 3.3 2.7 0 1 1 6.6 0Z',
  volume:'M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14',
  muted:'M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  sliders:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  library:'M3 6h10M3 11h7M3 16h4M17 16V4l4 2M17 16a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0Z',
  play:'M7 4v16l13-8Z',pause:'M6 5h4v14H6zM14 5h4v14h-4z',
  back:'M18 5v14L7 12zM5 5v14',next:'M6 5v14l11-7zM19 5v14',
  upload:'M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5',
  check:'M4 12l5 5L20 6'
}
export function icon(name) {
  const fill = ['play','pause','back','next'].includes(name) ? 'currentColor':'none'
  return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="'+fill+'" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>'
}

export function paintRing(hue=82) {
  const c=document.querySelector('#ring').getContext('2d')
  c.clearRect(0,0,1250,1000)
  c.save()
  c.translate(625,492)
  c.rotate(-.43)
  const {sin,cos,PI}=Math
  const halo=c.createRadialGradient(0,0,40,0,0,540)
  halo.addColorStop(0,'hsla('+hue+',90%,45%,0)')
  halo.addColorStop(.58,'hsla('+hue+',85%,50%,.10)')
  halo.addColorStop(1,'hsla('+hue+',90%,50%,0)')
  c.fillStyle=halo
  c.fillRect(-560,-560,1120,1120)
  c.globalCompositeOperation='lighter'
  for(let i=0;i<165;i++){
    const v=i*2*PI/165
    for(let j=0;j<620;j++){
      const u=j*2*PI/620
      const k=v+3*u+.52*sin(5*u)
      const r=330+cos(k)*(110+35*sin(3*u))+26*sin(4*u+v)
      const x=cos(u)*r
      const y=sin(u)*r*.69+sin(k)*94+43*sin(3*u+.8)
      const z=cos(k)*.25+sin(k)*.4+sin(u)*.35
      const a=.1+.58*((1+cos(3*v+u*2))/2)**2+.21*(1+sin(v+u))
      const size=1.55+z*.8
      c.fillStyle='hsla('+(hue+15*cos(u-1)-8*sin(v))+',98%,'+(40+z*13)+'%,'+a+')'
      c.fillRect(x,y,size,size)
    }
  }
  for(let j=0;j<2400;j++){
    const a=2*PI*Math.random(),r=260+Math.random()*298
    const s=Math.random()**3*3
    c.fillStyle='hsla('+hue+',90%,72%,'+(Math.random()*.55)+')'
    c.fillRect(r*cos(a),r*sin(a)*.78,s,s)
  }
  c.restore()
}

export function cover(canvas,key) {
  const c=canvas.getContext('2d'), n=canvas.width
  const colors={
    tide:['#085786','#36e4d7','#dcfd9e','#103c65'],
    nova:['#5c195d','#ff845a','#ffdfab','#401d67'],
    surround:['#24183e','#725ce5','#aefdab','#0f1140'],
    click:['#272a24','#97e343','#efffc6','#141715'],
    '':['#28218a','#c180fa','#ffddda','#381969']
  }[key]
  const g=c.createLinearGradient(0,0,n*.5,n)
  colors.forEach((v,i)=>g.addColorStop([0,.31,.63,1][i],v))
  c.fillStyle=g
  c.fillRect(0,0,n,n)
  c.save()
  c.scale(n/750,n/750)
  c.fillStyle=colors[2]
  c.beginPath()
  c.arc(450,295,150,0,Math.PI*2)
  c.fill()
  for(let y=0;y<180;y++){
    c.beginPath()
    for(let x=0;x<=750;x+=4){
      const h=355+y*3.4+70*Math.sin(x/155+y*.037)+32*Math.cos(x/73+y*.014)
      c.lineTo(x,h)
    }
    c.lineTo(750,1050)
    c.lineTo(0,1050)
    c.fillStyle=colors[3]
    c.fill()
    c.strokeStyle=colors[1]
    c.lineWidth=.5+(1+Math.cos(y*.18))*.83
    c.stroke()
  }
  c.restore()
}
