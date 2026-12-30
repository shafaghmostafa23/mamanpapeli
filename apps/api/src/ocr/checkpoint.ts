import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {serialize,deserialize} from 'node:v8';
import path from 'node:path';
import type {DB} from '../db.ts';
import type {PageState} from './jobs.ts';
import type {ImageBookletPage} from './imagebooklet.ts';
import type {PageLayout} from './textlayer.ts';
import type {PageOcr} from './jobs.ts';
export type PageSnapshot={state:PageState;layout?:PageLayout;picture?:ImageBookletPage;ocr?:PageOcr};
export async function digest(file:string){
 const h=createHash('sha256');
 for await(const chunk of createReadStream(file))h.update(chunk);
 return h.digest('hex');
}
export function checkpoints(db:DB,id:number,root:string,identity:string){
 return {
  async load(page:number):Promise<PageSnapshot|undefined>{
    const row=db.prepare('SELECT data,checksum FROM pdf_checkpoint WHERE import_id=? AND page=? AND identity=?').get(id,page,identity) as {data:Uint8Array;checksum:string}|undefined;
    if(!row)return;
    try{
      const value=deserialize(row.data) as PageSnapshot;
      const key=value.state.image;
      if(value.state.page!==page || value.state.status!=='done'||!key||path.dirname(key)!=='pdf-pages/'+id)return;
      if(await digest(path.join(root,key))===row.checksum)return value;
    }catch{ /* stale checkpoint: process this page again */ }
  },
  async save(snapshot:PageSnapshot){
    const image=snapshot.state.image;
    if(!image||snapshot.state.status!=='done')return;
    const data=serialize(snapshot);
    if(data.length>8*1024*1024)return;
    const hash=await digest(path.join(root,image));
    db.prepare('INSERT OR REPLACE INTO pdf_checkpoint(import_id,page,identity,data,checksum) VALUES(?,?,?,?,?)').run(id,snapshot.state.page,identity,data,hash);
  }
 };
}
