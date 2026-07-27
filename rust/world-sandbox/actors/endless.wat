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
    (loop $forever
      br $forever)
    i32.const 0))
