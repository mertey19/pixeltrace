//! Browser API. Only bounded batches, inspection snapshots and RAM bytes cross the boundary.
use crate::{
    cpu::RAM,
    elf::{self, Meta, PIXELS},
    isa::{disassemble, ABI},
    trace::Trace,
};
use serde_json::json;
use std::rc::Rc;
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct Engine {
    trace: Trace,
    meta: Rc<Meta>,
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl Engine {
    #[cfg_attr(target_arch = "wasm32", wasm_bindgen(constructor))]
    pub fn new(binary: &[u8], map: &str) -> Result<Engine, String> {
        let (machine, meta) = elf::load(binary, map)?;
        Ok(Self {
            trace: Trace::new(machine, meta.screen),
            meta: Rc::new(meta),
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
    pub fn heatmap(&self) -> Vec<u8> {
        (0..PIXELS)
            .map(|p| self.trace.history(p).len().min(2) as u8)
            .collect()
    }
    pub fn info(&self) -> String {
        json!({"screen":self.meta.screen,"stride":self.meta.stride,"map":self.meta.map,
               "abi":ABI,"ramSize":RAM,"limit":crate::trace::LIMIT})
        .to_string()
    }
    pub fn finished(&self) -> bool {
        self.trace.time() == self.trace.end() && self.trace.reason().is_some()
    }
    pub fn allocated_bytes(&self) -> usize {
        self.trace.allocated_bytes()
    }
    pub fn time(&self) -> usize {
        self.trace.time()
    }
    pub fn end(&self) -> usize {
        self.trace.end()
    }
    pub fn view(&self, pixel: usize, memory: u32) -> String {
        self.page_view(pixel, memory, 0)
    }
    pub fn page_view(&self, pixel: usize, memory: u32, skip: usize) -> String {
        let t = &self.trace;
        let m = &t.machine;
        let address = t.screen.saturating_add(pixel as u32);
        let ids = t.history(pixel);
        let last_id = ids.len().saturating_sub(skip);
        let first_id = last_id.saturating_sub(128);
        let writes:Vec<_>=ids[first_id..last_id].iter().map(|&id|{
            let d=t.events()[id as usize-1];
            let a=d.access.unwrap();
            let shift=(address-a.addr)*8;
            // Show the preceding source read, if present, independently of coordinates.
            let src=self.meta.source_data.and_then(|base|{
                let r=t.events()[..id as usize-1].iter().rev().filter(|d|!d.patch).find_map(|d|d.access)?;
                let offset=r.addr.wrapping_sub(base);
                (!r.write && offset<PIXELS as u32).then_some(offset)
            });
            json!({"id":id,"pc":d.pc,"asm":disassemble(d.word,d.pc),"line":self.meta.location(d.pc,d.word),
            "word":d.word,"modified":self.meta.modified(d.pc,d.word),
            "old":(a.old>>shift)&255,"value":(a.value>>shift)&255,"src":src,"addr":a.addr,"width":a.width})
        }).collect();
        let code: Vec<_> = self
            .meta
            .text
            .clone()
            .step_by(4)
            .map(|pc| {
                let word = m.read(pc, 4).unwrap();
                json!({"pc":pc,"asm":disassemble(word,pc),"line":self.meta.location(pc,word),"modified":self.meta.modified(pc,word),"word":word})
            })
            .collect();
        let read = self.meta.stride.and_then(|a| t.first_read(a)).map(|id| {
            let d = t.recorded()[id - 1];
            json!({"id":id,"pc":d.pc,"value":d.access.unwrap().value,
                "word":d.word,"line":self.meta.location(d.pc,d.word),"modified":self.meta.modified(d.pc,d.word)})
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
        let register = last.and_then(|d| d.reg).and_then(|(index, old)| {
            let value = m.regs[index as usize];
            (index != 0 && old != value)
                .then(|| json!({"index":index,"old":old,"value":value,"id":t.time()}))
        });
        let access = last.and_then(|d| d.access).map(|a| {
            json!({"addr":a.addr,"width":a.width,
            "value":a.value,"write":a.write,"old":a.old})
        });
        json!({"pc":m.pc,"regs":m.regs,"stop":t.reason(),"cpuStop":m.stop.map(|s|s.to_string()),"time":t.time(),"end":t.end(),
            "writes":writes,"writeCount":ids.len(),"writeStart":first_id,"stats":t.stats(),"code":code,"read":read,"patches":patches,
            "strideValue":self.meta.stride.and_then(|a|m.read(a,4).ok()),"lastPc":last.map(|d|d.pc),
            "register":register,"lastReg":register.as_ref().map(|r|&r["index"]),"access":access,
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
    let heat = e.heatmap();
    assert_eq!(heat[8255], 2);
    assert_eq!(heat.iter().filter(|&&x| x == 2).count(), 95);
    assert_eq!(heat.iter().filter(|&&x| x == 0).count(), 95);
    let patch = e.fork(e.meta.screen + PIXELS as u32 - 1, 1, 0xff).unwrap();
    assert_eq!(heat, patch.heatmap());
    e.seek(0);
    assert!(e.heatmap().iter().all(|&n| n == 0));
}

#[cfg(test)]
mod mapping_tests {
    use super::*;
    use serde_json::Value;
    const BIN: &[u8] = include_bytes!("../programs/harbor.elf");
    const MAP: &str = include_str!("../programs/harbor.json");
    fn view(e: &Engine) -> Value {
        serde_json::from_str(&e.view(8255, 0)).unwrap()
    }
    fn listing(v: &Value, pc: u32) -> &Value {
        v["code"]
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["pc"] == pc)
            .unwrap()
    }
    #[test]
    fn patched_words_lose_only_their_own_mapping() {
        let mut e = Engine::new(BIN, MAP).unwrap();
        e.run(120000, u32::MAX, u32::MAX, false);
        let base = view(&e);
        let w = &base["writes"][0];
        let pc = w["pc"].as_u64().unwrap() as u32;
        let word = e.trace.machine.read(pc, 4).unwrap();
        let stride = e.meta.stride.unwrap();
        let read = base["read"]["pc"].as_u64().unwrap() as u32;
        assert!(w["line"].is_number());
        for width in [1, 2, 4] {
            let mut edit = e.fork(pc, width, 0x13).unwrap();
            let changed = view(&edit);
            assert!(listing(&changed, pc)["line"].is_null(), "width {width}");
            assert_eq!(listing(&changed, pc)["modified"], true);
            assert_eq!(listing(&changed, read), listing(&base, read));
            assert_eq!(changed["writes"], base["writes"]);
            let restored = edit.fork(pc, 4, word).unwrap();
            assert_eq!(view(&restored)["code"], base["code"]);
            edit.back();
            assert_eq!(view(&edit)["code"], base["code"]);
            edit.step();
            assert_eq!(view(&edit)["code"], changed["code"]);
        }
        assert_eq!(view(&e.fork(stride, 4, 128).unwrap())["code"], base["code"]);
        assert_eq!(view(&e)["code"], base["code"]);
        // A different store keeps its own instruction even if code is restored later.
        let id = w["id"].as_u64().unwrap() as usize;
        e.seek(id - 1);
        let mut different = e.fork(pc, 4, word ^ (1 << 20)).unwrap();
        different.step();
        let restored = different.fork(pc, 4, word).unwrap();
        let stored = view(&restored);
        assert_eq!(stored["writes"][0]["modified"], true);
        assert!(stored["writes"][0]["line"].is_null());
        assert_ne!(stored["writes"][0]["asm"], w["asm"]);
        assert_eq!(listing(&stored, pc)["line"], w["line"]);
    }
    #[test]
    fn stale_or_missing_map_keeps_stride_read() {
        let mut bad: Value = serde_json::from_str(MAP).unwrap();
        bad["sha256"] = json!("0".repeat(64));
        for map in ["", &bad.to_string()] {
            let mut e = Engine::new(BIN, map).unwrap();
            e.run(120000, u32::MAX, u32::MAX, false);
            assert!(e.meta.map.is_none());
            let v = view(&e);
            assert_eq!(v["read"]["value"], 127);
            assert!(v["code"]
                .as_array()
                .unwrap()
                .iter()
                .all(|r| r["line"].is_null()));
        }
    }
}

#[test]
fn register_change_ignores_x0_and_same_value() {
    let mut engine = Engine::new(include_bytes!("../programs/tiles.elf"), "").unwrap();
    let pc = engine.trace.machine.pc;
    for (index, word) in [0x00100013, 0x00000093, 0x00500093].into_iter().enumerate() {
        engine = engine.fork(pc + 4 * index as u32, 4, word).unwrap();
    }
    for expected in [
        json!(null),
        json!(null),
        json!({"index":1,"old":0,"value":5,"id":6}),
    ] {
        engine.step();
        let v: serde_json::Value = serde_json::from_str(&engine.view(0, 0)).unwrap();
        assert_eq!(v["register"], expected);
    }
}
