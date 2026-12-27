/- Elaborate a Lean file and dump hover data (identifier types, docstrings,
   declaration links, tactic goals) as JSON on stdout.
   usage: lean --run tools/lean_info.lean File.lean -/
import Lean
open Lean Elab Meta

structure Item where
  s : Nat
  e : Nat
  kind : String
  name : String
  type : String
  doc : String
  link : String
  decl : Bool

def Item.toJson (i : Item) : Json :=
  Json.mkObj [("s", i.s), ("e", i.e), ("kind", i.kind), ("name", i.name),
    ("type", i.type), ("doc", i.doc), ("link", i.link), ("decl", i.decl)]

def apiLink (env : Environment) (n : Name) : String :=
  match env.getModuleIdxFor? n with
  | some idx =>
    let m := env.header.moduleNames[idx.toNat]!
    s!"https://lean-lang.org/doc/api/{m.toString.replace "." "/"}.html#{n}"
  | none => s!"#decl-{n}"

def headRange (stx : Syntax) : Option (Nat × Nat) := do
  let h ← stx.getHead?
  guard (h.getAtomVal.front.isAlpha)
  let p ← h.getPos? true
  let q ← h.getTailPos? true
  pure (p.byteIdx, q.byteIdx)

def process (ctx : ContextInfo) (info : Info) (acc : IO.Ref (Std.HashMap Nat Item)) : IO Unit := do
  match info with
  | .ofTermInfo ti =>
    unless ti.stx.isIdent do return
    let some p := ti.stx.getPos? | return
    let some q := ti.stx.getTailPos? | return
    let e := ti.expr.consumeMData
    let ty ← ctx.runMetaM ti.lctx do
      let t ← inferType e
      pure (toString (← ppExpr t))
    match e with
    | .const n _ =>
      let doc := (← ctx.runCoreM (findDocString? ctx.env n)).getD ""
      acc.modify (·.insert p.byteIdx
        { s := p.byteIdx, e := q.byteIdx, kind := "const", name := n.toString, type := ty,
          doc, link := apiLink ctx.env n, decl := ti.isBinder })
    | .fvar _ =>
      acc.modify (·.insert p.byteIdx
        { s := p.byteIdx, e := q.byteIdx, kind := "var", name := ti.stx.getId.toString, type := ty,
          doc := "", link := "", decl := false })
    | _ => pure ()
  | .ofTacticInfo ti =>
    let some (p, q) := headRange ti.stx | return
    if ti.goalsBefore.isEmpty then return
    let fmt (mctx : MetavarContext) (gs : List MVarId) : IO String := do
      let strs ← (ctx.runMetaM {} (do
        setMCtx mctx
        gs.mapM fun g => do pure (toString (← ppGoal g)))) 
      pure ("\n\n".intercalate strs)
    let before ← fmt ti.mctxBefore ti.goalsBefore
    let after ← fmt ti.mctxAfter ti.goalsAfter
    let after := if after.isEmpty then "no goals" else after
    acc.modify (·.insert p
      { s := p, e := q, kind := "tactic", name := "", type := before,
        doc := after, link := "", decl := false })
  | _ => pure ()

partial def walk (ctx? : Option ContextInfo) (t : InfoTree) (acc : IO.Ref (Std.HashMap Nat Item)) : IO Unit := do
  match t with
  | .context pc t => walk (pc.mergeIntoOuter? ctx?) t acc
  | .node i cs =>
    if let some ctx := ctx? then process ctx i acc
    for c in cs do walk ctx? c acc
  | .hole _ => pure ()

unsafe def main (args : List String) : IO UInt32 := do
  let file := args.head!
  let input ← IO.FS.readFile file
  initSearchPath (← findSysroot)
  enableInitializersExecution
  let inputCtx := Parser.mkInputContext input file
  let (header, parserState, messages) ← Parser.parseHeader inputCtx
  let (env, messages) ← processHeader header {} messages inputCtx
  let cmdState := Command.mkState env messages {}
  let s ← IO.processCommands inputCtx parserState cmdState
  let acc ← IO.mkRef ({} : Std.HashMap Nat Item)
  for t in s.commandState.infoState.trees do
    walk none t acc
  let items := (← acc.get).toArray.qsort (·.1 < ·.1) |>.map (·.2.toJson)
  let mut msgs : Array Json := #[]
  for m in s.commandState.messages.toList do
    msgs := msgs.push (Json.str (← m.toString))
  IO.println (Json.mkObj [("items", Json.arr items), ("messages", Json.arr msgs)]).compress
  return 0
