import 'fake-indexeddb/auto'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { db } from '../data/db'
import { initI18n } from '../i18n'
import { ExportView, ShareScheduleSheetView } from './ExportView'
import { parseSchedule } from '../domain/import/scheduleParser'
import type { Course, Table } from '../data/types'

beforeAll(()=>initI18n('zh-CN'))
afterEach(async()=>{cleanup();vi.restoreAllMocks();await db.delete();await db.open()})
const time=JSON.stringify([{node:1,start:'10:00',end:'10:45'}])
const source='{ "school": "Ａ校", "null": null }'
const table:Table & {importSourceJson:string}={id:1,name:'秋季',startDate:'2026-09-07',maxWeek:20,nodeCount:1,timeJson:'[]',smartConfigJson:'',periodTableId:3,isDefault:1,createdAt:0,importSourceJson:source}
const course:Course & {fixedDate:string}={id:1,groupId:'g',tableId:1,courseName:'实验',alias:'单次实验',teacher:'李',room:'A',note:'备注',day:1,startNode:1,step:1,startWeek:1,endWeek:20,type:0,color:'#FF123456',colorMode:0,ownTime:false,isIrregularNode:false,isIrregularTime:false,startTime:'',endTime:'',credit:0,level:0,fixedDate:'2026-09-15'}
async function seed(){await db.timetables.put(table);await db.courses.put(course);await db.periodTables.put({id:3,name:'实际作息',nodesPerDay:1,timeJson:time,smartConfigJson:'',createdAt:0,updatedAt:0})}

it.each(['export','sheet'] as const)('%s 分享文本 uses native markers and preserves fixed date, raw source and bound schedule',async(kind)=>{
  await seed()
  const writeText=vi.fn(async(_text:string)=>{});Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}})
  if(kind==='export') render(<ExportView onBack={()=>{}} />)
  else render(<ShareScheduleSheetView table={table} courses={[course]} onDismiss={()=>{}} />)
  await waitFor(()=>expect(screen.getByText('分享文本')).toBeTruthy())
  // Wait for the live course query before invoking the export action.
  if(kind==='export') await waitFor(()=>expect(screen.getByText(/1 门课程|1 门|1 个/)).toBeTruthy())
  fireEvent.click(screen.getByText('分享文本'))
  await waitFor(()=>expect(writeText).toHaveBeenCalledTimes(1))
  const text=writeText.mock.calls[0][0] as string
  expect(text).toContain('<<<SLEEPY-BEGIN>>>');expect(text).toContain('#sleepy-v1')
  const result=parseSchedule(text,0)
  if(!result.ok)throw result.error
  expect(result.value.importSourceJson).toBe(source)
  expect(result.value.periodTable?.name).toBe('实际作息')
  expect(result.value.courses[0]).toMatchObject({fixedDate:'2026-09-15',alias:'单次实验'})
  expect(result.value.timeJson).toContain('10:00')
})

it('failed clipboard writes show a failure instead of copied success',async()=>{
  await seed();Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:vi.fn(async()=>{throw Error('denied')})}})
  render(<ShareScheduleSheetView table={table} courses={[course]} onDismiss={()=>{}} />)
  fireEvent.click(screen.getByText('分享文本'))
  await waitFor(()=>expect(screen.getByText('导出失败，请重试。')).toBeTruthy())
  expect(screen.queryByText('已复制')).toBeNull()
})

function captureDownloads(){
  const blobs:Blob[]=[];const names:string[]=[]
  Object.defineProperty(URL,'createObjectURL',{configurable:true,value:vi.fn((b:Blob)=>{blobs.push(b);return 'blob:x'})})
  Object.defineProperty(URL,'revokeObjectURL',{configurable:true,value:vi.fn()})
  vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(function(this:HTMLAnchorElement){names.push(this.download)})
  const read=(b:Blob)=>new Promise<string>((resolve)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.readAsText(b)})
  return {blobs,names,read}
}
async function openExport(){
  render(<ExportView onBack={()=>{}} />)
  await waitFor(()=>expect(screen.getByText(/1 门课程|1 门|1 个/)).toBeTruthy())
}

it('导出页条目按分享、日历与助手分组排序',async()=>{
  await seed();await openExport()
  const text=document.body.textContent??''
  const positions=['分享网页预览链接','课表原生文件','分享文本','WakeUp 兼容 JSON','日历与助手','添加到系统日历','ICS 日历'].map((s)=>text.indexOf(s))
  expect(positions.every((p)=>p>=0)).toBe(true)
  expect([...positions].sort((a,b)=>a-b)).toEqual(positions)
})

it('ICS 条目默认周循环, 学期已结束也能导出事件',async()=>{
  await seed();await db.timetables.update(1,{startDate:'2020-09-07'});await db.courses.update(1,{fixedDate:'2020-09-15'} as Partial<Course>)
  const downloads=captureDownloads();await openExport()
  fireEvent.click(screen.getByText('ICS 日历'))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'ICS 日历'}))
  await waitFor(()=>expect(downloads.blobs).toHaveLength(1))
  expect(await downloads.read(downloads.blobs[0])).toContain('BEGIN:VEVENT')
})

it('所选范围内没有课程时提示且不下载',async()=>{
  await seed();await db.timetables.update(1,{startDate:'2020-09-07'});await db.courses.update(1,{fixedDate:'2020-09-15'} as Partial<Course>)
  const downloads=captureDownloads();await openExport()
  fireEvent.click(screen.getByText('添加到系统日历'))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'ICS 日历'}))
  await waitFor(()=>expect(screen.getByText('所选范围内没有课程，未导出文件')).toBeTruthy())
  expect(downloads.blobs).toHaveLength(0)
})

it('分享弹层的原生文件条目下载 .sleepy, 不写剪贴板',async()=>{
  await seed()
  const writeText=vi.fn(async()=>{});Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText}})
  const downloads=captureDownloads()
  render(<ShareScheduleSheetView table={table} courses={[course]} onDismiss={()=>{}} />)
  fireEvent.click(screen.getByText('课表原生文件'))
  await waitFor(()=>expect(downloads.names).toHaveLength(1))
  expect(downloads.names[0].endsWith('.sleepy')).toBe(true)
  expect(writeText).not.toHaveBeenCalled()
})

it('分享链接生成失败时显示具体原因',async()=>{
  await seed()
  Object.defineProperty(globalThis.crypto,'subtle',{configurable:true,value:undefined})
  try{
    render(<ShareScheduleSheetView table={table} courses={[course]} onDismiss={()=>{}} />)
    fireEvent.click(screen.getByText('分享网页预览链接'))
    await waitFor(()=>expect(screen.getByText(/非安全上下文/)).toBeTruthy())
  }finally{delete (globalThis.crypto as unknown as Record<string,unknown>).subtle}
})
