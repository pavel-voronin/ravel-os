(module
  (import "wasi_snapshot_preview1" "clock_time_get"
    (func $clock_time_get (param i32 i64 i32) (result i32)))
  (memory (export "memory") 1 1)

  (func (export "rwm_actor_abi_version") (result i32)
    i32.const 1)

  (func (export "rwm_actor_turn")
    (param $context i32)
    (param $context_len i32)
    (param $result i32)
    (param $result_capacity i32)
    (result i32)
    i32.const 0
    i64.const 0
    i32.const 0
    call $clock_time_get))
