/** Wing polls physical inputs on display frames. Preserve their order until the 60 Hz
 * rules consume them, including taps that begin and end between two rule ticks. */
export function actionEdges() {
  const pending:boolean[]=[];
  let physical=false, simulated=false;
  return {
    sample(held:boolean, pressed:boolean) {
      if(held!==physical) pending.push(held);
      else if(!held && pressed) pending.push(true,false);
      physical=held;
    },
    read(continuous=false) {
      const before=simulated;
      if(pending.length) simulated=pending.shift()!;
      return simulated && (continuous || !before);
    }
  };
}
