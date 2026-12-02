const stage=document.querySelector('#stage')
const object=document.querySelector('#folio-object')
const canvas=document.querySelector('#grain')
const ctx=canvas.getContext('2d')
const motion=matchMedia('(prefers-reduced-motion: reduce)')
object.onclick=()=>object.setAttribute('aria-pressed',String(object.getAttribute('aria-pressed')!=='true'))
stage.onpointermove=event=>{
  if(motion.matches)return
  const rect=stage.getBoundingClientRect()
  object.style.setProperty('--ry',((event.clientX-rect.left)/rect.width-.5)*34-19+'deg')
  object.style.setProperty('--rx',(0.5-(event.clientY-rect.top)/rect.height)*22+12+'deg')
}
stage.onpointerleave=()=>{object.style.removeProperty('--ry');object.style.removeProperty('--rx')}
let frame=0
function draw(){
  if(!ctx)return
  const w=canvas.clientWidth,h=canvas.clientHeight,d=Math.min(devicePixelRatio,2)
  if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)}
  ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h)
  for(let i=0;i<100;i++){
    const angle=i*2.4, phase=motion.matches?0:frame*.0007
    const radius=.12+(i%22)*.014
    const x=w/2+Math.cos(angle+phase)*w*radius,y=h/2+Math.sin(angle+phase)*h*radius
    ctx.fillStyle=i%3?'#5142a687':'#75a365b2'
    ctx.fillRect(x,y,i%5===0?4:2,i%5===0?4:2)
  }
}
new ResizeObserver(draw).observe(stage)
function tick(){if(!motion.matches&&!document.hidden){frame++;draw()}requestAnimationFrame(tick)}
requestAnimationFrame(tick)
export function renderScene(record){
  stage.dataset.state=record?.state??'EMPTY'
  document.querySelector('#doc-number').textContent=record?.number??'—'
  document.querySelector('#opening').textContent=record?.published||'—'
  document.querySelector('#closing').textContent=record?.closes||'—'
  document.querySelector('#seal-label').textContent=record?.state??'AWAITING RECORD'
}
