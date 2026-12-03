// QR Code Model 2, versão 5-L, byte mode, máscara 0, PNG local sem serviço externo.
function quoteQrMatrix_(value){
  const bytes=Array.from(value).map(c=>c.charCodeAt(0));
  if(bytes.length>106||bytes.some(c=>c>127))throw new Error('URL de validação excede a capacidade do QR.');
  const bits=[],push=(v,n)=>{for(let i=n-1;i>=0;i--)bits.push((v>>>i)&1);};
  push(4,4);push(bytes.length,8);bytes.forEach(b=>push(b,8));push(0,Math.min(4,864-bits.length));
  while(bits.length%8)bits.push(0);
  const data=[];for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((a,b)=>a*2+b,0));
  for(let i=0;data.length<108;i++)data.push(i%2?17:236);
  const mul=(x,y)=>{let z=0;while(y){if(y&1)z^=x;y>>>=1;x<<=1;if(x&256)x^=285;}return z;};
  let gen=[1],root=1;
  for(let i=0;i<26;i++){let next=Array(gen.length+1).fill(0);gen.forEach((g,j)=>{next[j]^=g;next[j+1]^=mul(g,root);});gen=next;root=mul(root,2);}
  const remainder=data.concat(Array(26).fill(0));
  for(let i=0;i<data.length;i++){const factor=remainder[i];for(let j=0;j<gen.length;j++)remainder[i+j]^=mul(gen[j],factor);}
  const stream=data.concat(remainder.slice(108)).flatMap(b=>Array.from({length:8},(_,j)=>(b>>>(7-j))&1));
  const n=37,m=Array.from({length:n},()=>Array(n).fill(null));
  const set=(x,y,v)=>{if(x>=0&&y>=0&&x<n&&y<n)m[y][x]=!!v;};
  for(let i=0;i<n;i++){set(6,i,i%2===0);set(i,6,i%2===0);}
  for(const [cx,cy] of [[3,3],[n-4,3],[3,n-4]])for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){const d=Math.max(Math.abs(dx),Math.abs(dy));set(cx+dx,cy+dy,d!==2&&d!==4);}
  for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(30+dx,30+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
  const format=0x77c4,bit=i=>(format>>>i)&1;
  for(let i=0;i<=5;i++)set(8,i,bit(i));
  set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8));
  for(let i=9;i<15;i++)set(14-i,8,bit(i));
  for(let i=0;i<8;i++)set(n-1-i,8,bit(i));
  for(let i=8;i<15;i++)set(8,n-15+i,bit(i));
  set(8,n-8,true);
  let k=0,up=true;
  for(let right=n-1;right>=1;right-=2){if(right===6)right=5;
    for(let v=0;v<n;v++){const y=up?n-1-v:v;
      for(let j=0;j<2;j++){const x=right-j;if(m[y][x]===null){const b=k<stream.length?stream[k]:0;k++;m[y][x]=!!(b^((x+y)%2===0?1:0));}}
    }up=!up;
  }
  if(k!==1079)throw new Error('Falha interna na matriz QR.');
  return m;
}
function quoteQrPng_(value){
  const m=quoteQrMatrix_(value),scale=4,side=(m.length+8)*scale,raw=[];
  for(let y=0;y<side;y++){raw.push(0);for(let x=0;x<side;x++){const r=Math.floor(y/scale)-4,c=Math.floor(x/scale)-4;raw.push(r>=0&&c>=0&&r<m.length&&c<m.length&&m[r][c]?0:255);}}
  const u32=n=>[(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];
  const crc=a=>{let c=0xffffffff;for(const b of a){c^=b;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
  const chunk=(name,a)=>{const t=Array.from(name).map(c=>c.charCodeAt(0)).concat(a);return u32(a.length).concat(t,u32(crc(t)));};
  const z=[0x78,0x01];let a=1,b=0;for(const v of raw){a=(a+v)%65521;b=(b+a)%65521;}
  for(let p=0;p<raw.length;p+=65535){const block=raw.slice(p,p+65535),n=block.length;z.push(p+n===raw.length?1:0,n&255,n>>>8,(~n)&255,((~n)>>>8)&255,...block);}
  z.push(...u32((b<<16)|a));
  const png=[137,80,78,71,13,10,26,10].concat(chunk('IHDR',u32(side).concat(u32(side),[8,0,0,0,0])),chunk('IDAT',z),chunk('IEND',[]));
  return Utilities.newBlob(png.map(v=>v>127?v-256:v),'image/png','validacao.png');
}
