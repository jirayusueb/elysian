### FR-1, Major

**Scope:** `packages/di/src/main.ts#L38-L58`

**Finding:** ถ้า `serve` reject หลังจากมีการ stop ไปแล้ว error นั้นจะหายเงียบ `run()` คืนค่า 0 และไม่เรียก `onError` สาเหตุคือ `.catch` ส่งต่อไปที่ `shutdown()` ซึ่ง return ทันทีเมื่อ `stopped.aborted` เป็นจริง ตัวอย่างที่เจอได้จริงคือได้ SIGTERM ระหว่างที่ async `serve` ยัง listen/connect ไม่เสร็จ แล้ว serve ล้ม ผลที่ได้ขัดกับ README ("The code is 0 unless start, `serve` … failed") และเป็น regression จาก baseline เพราะของเดิม `catch (error) { fail(error); stop.abort(error); }` เรียก `fail` ทุกครั้ง

**Evidence:** probe `/tmp/di-review-FinalReviewer/p1.ts` ให้ serve ล้มที่ 20ms และ abort ที่ 5ms ได้ผล `serve-fails-after-stop code 0 errors 0`

**Fix:** `.catch((error) => { fail(error ?? new Error("serve threw undefined")); stop.abort(error); })` แยก reporting ออกจาก guard ของ `shutdown`

### FR-2, Major

**Scope:** `packages/di/src/container.ts#L299-L304`, `#L326`

**Finding:** `scope.own(x)` บันทึก `x` ลง `#seen` แม้ไม่ได้ลงทะเบียน release ไว้ พอ factory คืน `x` ตัวเดิมที่มี `{ dispose: fn }` เส้นทาง `adopt` จะ return เร็วตรง `#seen.has` ทำให้ `options.dispose` ถูกทิ้งเงียบๆ มีสองกรณี:

- pool ที่ไม่มี disposer จะไม่ถูกปิดเลย ทรัพยากรรั่ว
- object ที่มี `Symbol.dispose` จะถูกปิดด้วยตัวเองแทน `fn`

ทั้งสองกรณีขัดกับ README L50 "A function closes the value instead" ทั้งที่รูปแบบนี้ (own ก่อน init แล้ว return) คือ recipe ที่ README สอนเอง

**Evidence:** จาก p1.ts:

- `own+dispose option: []` คือ `end` ไม่ถูกเรียกเลย
- `own(sym)+dispose option: [ "sym" ]` คือ custom dispose ไม่ถูกเรียก

**Fix:** ใน `own` ให้ mark seen เฉพาะตอนที่ register release ได้จริง เช่นเพิ่ม flag ให้ `adopt` ทำ `if (!release) return` ก่อน `#seen.add` สำหรับการเรียกจาก `own` หรือถ้าค่าที่ return มาเคยถูก `own` ไว้แล้วและ `close` เป็น function ให้ใช้ `close` นั้นแทน พร้อมเพิ่ม test หนึ่งตัว

### FR-3, Major

**Scope:** `packages/di/src/main.ts#L103-L107`

**Finding:** timer ของ `shutdownTimeout` ถูก `.unref()` ไว้ บน Node ถ้า teardown/dispose ค้างโดยไม่ได้ถือ handle อะไรอยู่ process จะ drain แล้วออกเองก่อน timer จะทำงาน ได้ exit 0 ถ้าไม่ใช้ TLA หรือ 13 ถ้าใช้ TLA ไม่ใช่ "forced exit 1" ตามที่ README สัญญา และ dispose ก็ไม่ได้รัน การ unref ไม่ได้ช่วยอะไรเลย เพราะ `runMain` จบด้วย `process.exit` อยู่แล้วทุกทาง timer ที่ยัง ref อยู่จึงไม่หน่วงการออก

**Evidence:** p2/p3 (teardown ค้างตลอด, `shutdownTimeout: 1500`):

| runtime | ไม่ใช้ TLA           | ใช้ TLA                                                    |
| ------- | -------------------- | ---------------------------------------------------------- |
| Node    | `exit 0 after 54 ms` | `Detected unsettled top-level await … exit 13 after 53 ms` |
| Bun     | —                    | `exit 1 after 1552 ms`                                     |

test ใน repo ผ่านได้เพราะรันบน Bun เท่านั้น

**Fix:** ลบ `.unref()` ออก

### FR-4, Major

**Scope:** `packages/di/src/container.ts#L146-L158`, `packages/di/README.md#L273`

**Finding:** rename map ที่ไม่ injective เช่น `include(mod, { a: "x", b: "x" })` ผ่าน type-check โดยไม่มี error แต่ `start()` reject ด้วย `duplicate` ขัดกับ README ที่บอกว่า `duplicate` "reachable only when types are bypassed" นอกจากนี้ SC-7 fix #1 (require injective rename at type level) ที่ระบุว่า apply แล้วก็ยังไม่ได้ทำจริง

**Evidence:** probe `p5.ts` ได้ `tsc rc=0` และ runtime ได้ `duplicate x duplicate: "x" is already provided…`

**Fix:** เพิ่ม check ใน `include` ว่าค่าใน `R` ที่ map มาจาก key ใน `P2` ต้องไม่ซ้ำกัน และให้ขึ้นข้อความ `"<x> is provided twice by this rename"` หรือถ้าไม่ทำ ก็ต้องแก้แถวนั้นใน README

### FR-5, Major

**Scope:** `packages/di/src/main.ts#L26-L65`, `packages/di/src/container.ts` (ทั้ง bundle)

**Finding:** Success criterion 6 ยังไม่ผ่านสองข้อ และไม่มีบันทึก waiver ใน `checkpoint.md`/`ledger.md`:

- bundle ของ `Registry` import ใหญ่กว่า baseline 3279 B
- `run()` ยาว 39 บรรทัด (38 ไม่นับบรรทัดว่าง) เกินเพดาน 30 LOC

**Evidence:** ใช้ `bun build --minify` แบบเดียวกันทั้งคู่ (`console.log(X)` wrapper):

|          | min                               | gzip   |
| -------- | --------------------------------- | ------ |
| ใหม่     | 3676 B                            | 1617 B |
| baseline | 3279 B (ตรงกับตัวเลขที่บันทึกไว้) | —      |

ส่วน `run` อยู่ที่ L26 ถึง L65

**Fix:**

- แยก `run()` เป็น `startOrReport()`, `serveUntilStopped()` และ `close()` ให้แต่ละตัวไม่เกิน 30 LOC
- ตัด bundle ลงให้ต่ำกว่า 3279 B หรือขอ waiver ตัวเลขใหม่จากผู้ใช้อย่างชัดเจน

## Optional smells

- `errors.ts#L9`: `suppressed` เป็น `ContainerError[]` ที่แก้ไขได้ ส่วน design กำหนด `readonly ContainerError[]`
- README L263: ข้อความ "every throw of … `inject()` is a ContainerError" ไม่จริง เพราะ error ที่ `fn` throw จะทะลุออกมาแบบดิบ
- `types.test.ts`: `@ts-expect-error` ยืนยันแค่ว่ามี error เกิดขึ้น ไม่ได้ pin ข้อความ "provide db before repo" ตาม criterion 3 ถ้าข้อความถดถอยก็จะไม่มี test ไหนจับได้ (ตอนนี้ข้อความถูกต้อง ยืนยันด้วย tsc probe แล้ว)
- `container.ts` (renamed Proxy `get`): symbol key ไป map เป็น `deps[""]` ควร return `undefined` แทน
- README "How it works" บอกว่า deps เป็น "plain object" แต่ใน module ที่ถูก rename จริงๆ เป็น Proxy ทำให้ spread หรือ `Object.keys` ได้ `{}` ตอนนี้มีเขียนไว้แค่ใน comment ของโค้ด

hard findings remain

ไม่ได้รัน suite ทั้งชุดหรือ lint/fmt และไม่ได้ตรวจ Deno ทุก finding มี probe อยู่ใน `/tmp/di-review-FinalReviewer/`
