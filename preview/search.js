/* Pure local search ranking. No server, network, or external index. */
(() => {
  'use strict';
  const normalize = (value) => String(value || '').normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
  const WORDS = /\S+/g;
  const fields = [['title',125],['artist',105],['album',82],['label',88],['fileName',50],['path',23]];
  const cut = (v) => v.length > 160 ? v.slice(-160) : v;
  function prep(track) {
    const items = fields.map(([key,weight]) => {
      const value = normalize(key === 'path' ? cut(track.path || track.relativePath || '') : track[key]);
      return {key,weight,value,words:value.match(WORDS)||[]};
    });
    track._search = items;
    return track;
  }
  function editDistanceAtMostTwo(a,b) {
    if (Math.abs(a.length-b.length) > 2) return 3;
    let previous = Array.from({length:b.length+1},(_,i)=>i);
    for (let i=1;i<=a.length;i++) {
      const row = [i];
      let minimum = i;
      for(let j=1;j<=b.length;j++) {
        const cost = a[i-1] === b[j-1] ? 0 : 1;
        const n = Math.min(previous[j]+1,row[j-1]+1,previous[j-1]+cost);
        row.push(n); minimum=Math.min(minimum,n);
      }
      if(minimum>2) return 3;
      previous=row;
    }
    return previous[b.length];
  }
  function subsequence(query, word) {
    if (query.length < 3 || query.length > word.length) return false;
    let j=0;
    for(const c of word) if (c===query[j]) j++;
    return j===query.length;
  }
  function matchScore(token, field, fuzzy=false) {
    const s=field.value;
    if (!s) return 0;
    if (s===token) return field.weight+55;
    let best=0;
    for(const word of field.words) {
      if(word===token) return field.weight+42;
      if(word.startsWith(token)) best=Math.max(best, field.weight+33-Math.min(word.length-token.length,12));
      else if(word.includes(token) && token.length>=3) best=Math.max(best, field.weight+17);
      else if(fuzzy && token.length >= 4 && word.length>=3 && Math.abs(word.length-token.length)<=2) {
        const diff=editDistanceAtMostTwo(token,word);
        if(diff<=2) best=Math.max(best,field.weight+(diff===1?13:3));
      } else if(fuzzy && subsequence(token,word)) best=Math.max(best,field.weight+1);
    }
    if(s.includes(token)) best=Math.max(best,field.weight+9);
    return best;
  }
  function score(track,tokens,fuzzy=false) {
    const prepared = track._search || prep(track)._search;
    let sum=0;
    for(const token of tokens) {
      let top=0;
      for(const field of prepared) top=Math.max(top,matchScore(token,field,fuzzy));
      if (!top) return 0; // all query tokens must match somewhere
      sum += top;
    }
    return sum + (tokens.length>1?tokens.length*13:0);
  }
  function search(tracks, query, limit=4) {
    const tokens=normalize(query).split(' ').filter(Boolean);
    if(!tokens.length) return tracks.slice(0,limit);
    const matches=[];
    const collect=(fuzzy)=>{
      const seen=new Set(matches.map(m=>m.track));
      for (const t of tracks) {
        if (seen.has(t)) continue;
        const rank=score(t,tokens,fuzzy);
        if(!rank)continue;
        if(matches.length<limit || rank>matches[matches.length-1].rank) {
          matches.push({track:t,rank});seen.add(t);
          matches.sort((a,b)=>b.rank-a.rank||a.track.title.localeCompare(b.track.title));
          if(matches.length>limit){const dropped=matches.pop();seen.delete(dropped.track);}
        }
      }
    };
    collect(false); // fast exact/prefix/substring scan for every keystroke
    if(matches.length<limit)collect(true); // typo-tolerant fallback only when needed
    return matches.map(m=>m.track);
  }
  window.CyberwaveSearch={normalize,prep,search,score,editDistanceAtMostTwo};
})();
