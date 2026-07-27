(module
  (memory (export "memory") 1 1)

  (func (export "rwm_actor_abi_version") (result i32)
    i32.const 1)

  (func (export "rwm_actor_turn")
    (param $context i32)
    (param $context_len i32)
    (param $result i32)
    (param $result_capacity i32)
    (result i32)

    ;; A deterministic committed result that requests one external effect.
    local.get $result
    i32.const 0x31525752
    i32.store
    local.get $result
    i32.const 1
    i32.store offset=4
    local.get $result
    i32.const 0
    i32.store offset=8
    local.get $result
    i32.const 1
    i32.store offset=12

    local.get $result
    local.get $context
    i64.load offset=40
    local.get $context
    i64.load offset=48
    i64.add
    i64.store offset=16

    ;; The requested effect value is input_value * 10. The guest asks; the
    ;; sandbox independently decides whether the context grants that right.
    local.get $result
    local.get $context
    i64.load offset=48
    i64.const 10
    i64.mul
    i64.store offset=24
    local.get $result
    i32.const 0
    i32.store offset=32

    i32.const 64))
