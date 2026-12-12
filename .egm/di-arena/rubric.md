# Arena rubric (candidates never see this)

1. Hello: lines and concepts before a started container with one class depending on one value.
2. Mistake feedback: of 6 common mistakes (duplicate key, wrong order/missing dep, module missing need, override unknown key, override wrong type, starting a module), how many fail at compile time with a message naming the fix.
3. Lifecycle safety: rollback on failed start, newest-first dispose, a resource opened then failing init is disposed once, shared object disposed at most once.
4. Size: core code lines and `minify` bytes for the smallest useful import.
5. Concepts: public symbols and rules a user must learn.
6. Neutrality: framework/runtime couplings in core.
