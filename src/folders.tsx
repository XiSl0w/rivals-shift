import { useEffect, useState, type CSSProperties, type DragEvent, type HTMLAttributes } from 'react';
import { Folder, FolderPlus, Star, Crown, Swords, Heart, Zap, Shield, Target, Trophy, Flame, Bot, Gem, Pencil, GripVertical, Check, X, Trash2 } from 'lucide-react';
import type { AccountFolder, LibraryLayout, FolderRename, RivalProfile, SteamAccount } from './types';
import './folders.css';

const icons = {folder: Folder, star: Star, crown: Crown, swords: Swords, heart: Heart, bolt: Zap, shield: Shield, target: Target, trophy: Trophy, flame: Flame, bot: Bot, gem: Gem};
const colors = ['#b598ff','#71aaff','#42d5cd','#95d771','#ffbf58','#ff8466','#ff82be'];
const blank = {name:'', color: colors[0], icon:'folder'};
const tint = (color: string) => ({'--folder-color': color} as CSSProperties);
const accountType = 'application/x-rival-account';
const folderType = 'application/x-rival-folder';

function FolderIcon({folder}: {folder: AccountFolder}) {
  const Icon = icons[folder.icon as keyof typeof icons] ?? Folder;
  return <Icon size={14} color={folder.color}/>;
}

export function CardGrip() {
  return <GripVertical className="card-grip" size={14} aria-hidden/>;
}

export function FolderLabel({folder}: {folder?: AccountFolder}) {
  return folder ? <><FolderIcon folder={folder}/><span className="folder-label">{folder.name}</span></> : <><FolderPlus size={13}/> Folder</>;
}

function reorder<T>(items: T[], from: T, to: T) {
  const next = items.slice();
  const target = items.indexOf(to);
  next.splice(items.indexOf(from), 1);
  next.splice(target, 0, from);
  return next;
}

type Options = {
  api: Pick<NonNullable<Window['rivalShift']>, 'getLibraryLayout'|'setLibraryLayout'>;
  accounts: SteamAccount[];
  profiles: Record<string,RivalProfile>;
  custom: boolean;
  filter: string;
  filterBy: (name:string)=>void;
  assign: (account:SteamAccount, name:string)=>void;
  rename: (change:FolderRename)=>void;
  notify: (text:string)=>void;
};

export function useFolders({api,accounts,profiles,custom,filter,filterBy,assign,rename,notify}:Options) {
  const [layout,setLayout] = useState<LibraryLayout>({folders:[],order:[]});
  const [editing,edit] = useState<AccountFolder|null>(null);
  const [busy,setBusy] = useState(false);
  useEffect(()=>{api.getLibraryLayout().then(setLayout).catch(()=>notify('Could not read your account folders.'));},[api,notify]);
  const names = new Set(Object.values(profiles).map(p=>p.group?.trim()).filter((n):n is string=>!!n));
  layout.folders.forEach(f=>names.delete(f.name));
  const folders = [...layout.folders,...[...names].sort().map((name,i)=>({...blank,name,color:colors[i%colors.length]}))];
  const find = (name?:string)=>folders.find(f=>f.name===name?.trim());
  const order = [...new Set([...layout.order,...accounts.map(a=>a.steamId64)])];

  async function save(next:LibraryLayout,change?:FolderRename) {
    if(busy) return;
    setBusy(true);
    try {
      await api.setLibraryLayout(next,change);
      setLayout(next);
      if(change) {
        rename(change);
        if(filter === 'folder:'+change.from) filterBy(change.to ? 'folder:'+change.to : 'all');
      }
      edit(null);
    } catch(error) {notify(error instanceof Error ? error.message : 'Could not save the library layout.');}
    finally {setBusy(false);}
  }

  // Legacy groups can otherwise disappear when the final account moves away.
  async function remember(name: string) {
    if (!find(name) && name) {
      await save({folders:[...folders,{...blank,name,color:colors[folders.length%colors.length]}],order});
    } else if (names.size) {
      await save({folders,order});
    }
  }

  const drag = (id:string,folder=false):HTMLAttributes<HTMLDivElement> => ({
    draggable: custom,
    onDragStart(e) {
      if(!custom){e.preventDefault();return;}
      e.dataTransfer.setData(folder ? folderType : accountType,id);
      e.dataTransfer.effectAllowed='move';
    },
    onDragOver(e) {
      if(!custom || !e.dataTransfer.types.some(t=>t===accountType || (folder && t===folderType))) return;
      e.preventDefault();
      e.currentTarget.classList.add('folder-drop');
    },
    onDragLeave(e) {if(!e.currentTarget.contains(e.relatedTarget as Node|null)) e.currentTarget.classList.remove('folder-drop');},
    onDrop(e:DragEvent<HTMLDivElement>) {
      e.currentTarget.classList.remove('folder-drop');
      if(!custom) return;
      e.preventDefault();
      const source = accounts.find(a=>a.steamId64===e.dataTransfer.getData(accountType));
      if(source) {
        if(folder) assign(source,id);
        else if(source.steamId64!==id) void save({folders,order:reorder(order,source.steamId64,id)});
      } else if(folder) {
        const from=find(e.dataTransfer.getData(folderType)), to=find(id);
        if(from && to && from!==to) void save({folders:reorder(folders,from,to),order});
      }
    }
  });
  const shelf = <div className="folder-strip">
    <button className="folder-new" onClick={()=>edit(blank)}><FolderPlus size={15}/> New folder</button>
    {folders.length>0 && <div className="folder-chips">
      <button aria-pressed={filter==='all'} onClick={()=>filterBy('all')}>All</button>
      {folders.map(f=><div key={f.name} className="folder-chip" style={tint(f.color)} {...drag(f.name,true)}>
        <button title={f.name} aria-pressed={filter==='folder:'+f.name} onClick={()=>filterBy(filter==='folder:'+f.name?'all':'folder:'+f.name)}>
          {custom && <GripVertical size={12}/>}<FolderIcon folder={f}/><span>{f.name}</span><small>{accounts.filter(a=>profiles[a.steamId64]?.group?.trim()===f.name).length}</small>
        </button>
        <button title={'Edit '+f.name} aria-label={'Edit '+f.name} onClick={()=>edit(f)}><Pencil size={12}/></button>
      </div>)}
    </div>}
    {!folders.length && <small>Organize your accounts with colors and icons</small>}
  </div>;

  return {drag,find,shelf,folders,remember,order:layout.order,editor:editing && <FolderEditor current={editing} busy={busy} taken={n=>folders.some(f=>f.name!==editing.name && f.name.toLowerCase()===n.toLowerCase())} close={()=>edit(null)} commit={next=>{
    const change = editing.name && editing.name!==next?.name ? {from:editing.name,to:next?.name||''}:undefined;
    const updated = folders.flatMap(f=>f.name!==editing.name ? [f] : next ? [next] : []);
    if(!editing.name && next) updated.push(next);
    void save({folders:updated,order},change);
  }}/>};
}

function FolderEditor({current,taken,busy,close,commit}:{current:AccountFolder;taken:(name:string)=>boolean;busy:boolean;close:()=>void;commit:(next?:AccountFolder)=>void}) {
  const [value,set]=useState(current);
  const [remove,confirm]=useState(false);
  const name=value.name.trim();
  return <div className="modal-backdrop"><form role="dialog" aria-label="Folder editor" className="modal-card folder-editor" style={tint(value.color)} onSubmit={e=>{e.preventDefault();if(name&&!taken(name)&&!busy)commit({...value,name});}}>
    <button type="button" aria-label="Close" className="modal-close" onClick={close}><X size={17}/></button>
    <div className="modal-icon"><FolderIcon folder={value}/></div><h2>{current.name ? 'Edit folder':'New folder'}</h2>
    <label className="form-label"><span>Folder name</span><input autoFocus value={value.name} maxLength={32} placeholder="Ranked, practice, main…" onChange={e=>set({...value,name:e.target.value})}/></label>
    {taken(name)&&<p role="alert">Choose a unique folder name.</p>}
    <div className="folder-colors">{colors.map(color=><button key={color} type="button" aria-label={color} style={{backgroundColor:color}} onClick={()=>set({...value,color})}>{color===value.color&&<Check size={15}/>}</button>)}<input type="color" aria-label="Custom folder color" value={value.color} onChange={e=>set({...value,color:e.target.value})}/></div>
    <div className="folder-icons">{Object.entries(icons).map(([icon,Symbol])=><button key={icon} type="button" aria-label={icon} aria-pressed={value.icon===icon} onClick={()=>set({...value,icon})}><Symbol size={18}/></button>)}</div>
    {remove&&<p>Accounts in this folder will become unfiled.</p>}
    <div className="modal-actions">{current.name && <button type="button" disabled={busy} className="secondary-button" onClick={()=>remove?commit():confirm(true)}><Trash2 size={14}/>{remove?'Confirm delete':'Delete'}</button>}<button type="submit" className="primary-button" disabled={!name||taken(name)||busy}>{current.name?'Save changes':'Create folder'}</button></div>
  </form></div>;
}
