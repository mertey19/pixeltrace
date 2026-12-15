//! Browser API. Only bounded batches, inspection snapshots and RAM bytes cross the boundary.
use crate::{
    cpu::RAM,
    elf::{self, Meta, PIXELS},
    isa::{disassemble, ABI},
    trace::Trace,
};
use serde_json::json;
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct Engine {
    trace: Trace,
    meta: Meta,
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl Engine {
    #[cfg_attr(target_arch = "wasm32", wasm_bindgen(constructor))]
    pub fn new(binary: &[u8], map: &str) -> Result<Engine, String> {
        let (machine, meta) = elf::load(binary, map)?;
        Ok(Self {
            trace: Trace::new(machine, meta.screen),
            meta,
        })
    }
    pub fn fork(&self, addr: u32, width: u8, value: u32) -> Result<Engine, String> {
        Ok(Self {
            trace: self.trace.fork(addr, width, value)?,
            meta: self.meta.clone(),
        })
    }
    pub fn run(&mut self, count: usize, brk: u32, watch: u32, resume: bool) -> Option<String> {
        self.trace.run(count, brk, watch, resume)
    }
    pub fn step(&mut self) {
        self.trace.step();
    }
    pub fn back(&mut self) {
        self.trace.back();
    }
    pub fn seek(&mut self, time: usize) {
        self.trace.seek(time);
    }
    pub fn frame(&self) -> Vec<u8> {
        self.trace.frame().to_vec()
    }
    pub fn info(&self) -> String {
        json!({"screen":self.meta.screen,"stride":self.meta.stride,"map":self.meta.map,
               "abi":ABI,"ramSize":RAM})
        .to_string()
    }
    pub fn view(&self, pixel: usize, memory: u32) -> String {
        let t = &self.trace;
        let m = &t.machine;
        let address = t.screen.saturating_add(pixel as u32);
        let writes:Vec<_>=t.history(pixel).iter().map(|&id|{
            let d=t.events()[id as usize-1];
            let a=d.access.unwrap();
            let shift=(address-a.addr)*8;
            // Show the preceding source read, if present, independently of coordinates.
            let src=self.meta.source_data.and_then(|base|{
                let r=t.events()[..id as usize-1].iter().rev().find_map(|d|d.access)?;
                let offset=r.addr.wrapping_sub(base);
                (!r.write && offset<PIXELS as u32).then_some(offset)
            });
            json!({"id":id,"pc":d.pc,"asm":disassemble(d.word,d.pc),"line":self.meta.line(d.pc),
            "old":(a.old>>shift)&255,"value":(a.value>>shift)&255,"src":src,"addr":a.addr,"width":a.width})
        }).collect();
        let code: Vec<_> = self
            .meta
            .text
            .clone()
            .step_by(4)
            .map(|pc| {
                let word = m.read(pc, 4).unwrap();
                json!({"pc":pc,"asm":disassemble(word,pc),"line":self.meta.line(pc),"word":word})
            })
            .collect();
        let read = self.meta.stride.and_then(|a| t.first_read(a)).map(|id| {
            let d = t.recorded()[id - 1];
            json!({"id":id,"pc":d.pc,"value":d.access.unwrap().value})
        });
        let patches: Vec<_> = t
            .recorded()
            .iter()
            .enumerate()
            .filter(|(_, d)| d.patch)
            .map(|(i, d)| {
                let a = d.access.unwrap();
                json!({"id":i+1,"addr":a.addr,"value":a.value,"old":a.old,"width":a.width})
            })
            .collect();
        let start = ((memory as usize).min(RAM - 64) / 16) * 16;
        let last = t.events().last();
        let access = last.and_then(|d| d.access).map(|a| {
            json!({"addr":a.addr,"width":a.width,
            "value":a.value,"write":a.write,"old":a.old})
        });
        json!({"pc":m.pc,"regs":m.regs,"stop":t.reason(),"time":t.time(),"end":t.end(),
            "writes":writes,"stats":t.stats(),"code":code,"read":read,"patches":patches,
            "strideValue":self.meta.stride.and_then(|a|m.read(a,4).ok()),"lastPc":last.map(|d|d.pc),
            "lastReg":last.and_then(|d|d.reg.map(|r|r.0)),"access":access,
            "memStart":start,"bytes":&m.ram[start..start+64],"pixel":pixel,
            "selected":m.ram.get(address as usize)})
        .to_string()
    }
}
#[test]
fn serialized_view_and_frame_agree() {
    let mut e = Engine::new(
        include_bytes!("../programs/harbor.elf"),
        include_str!("../programs/harbor.json"),
    )
    .unwrap();
    e.run(100000, u32::MAX, u32::MAX, false);
    let v: serde_json::Value = serde_json::from_str(&e.view(8255, 32768)).unwrap();
    assert_eq!(v["selected"], e.frame()[8255]);
    assert_eq!(v["writes"][0]["src"], 8319);
    assert_eq!(v["writes"][1]["src"], 8320);
    assert_eq!(v["bytes"][0], 127);
}
