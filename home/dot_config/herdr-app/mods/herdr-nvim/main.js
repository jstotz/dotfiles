// Relays the commands herdr-nvim's binary sends to a mod named "herdr-nvim"
// (swap:<tab>:<file>, reveal:<tab>, toggle:<tab>) to My Files, which took over
// that mod's job. Sits in the layout as an empty floating block, so it runs.
import { View, div } from "gpui-kit";
import { nextCommand, run } from "herdr";

export default class Relay extends View {
  init(_props, cx) {
    cx.spawn(async () => {
      for (;;) run(`my-files.${await nextCommand()}`);
    });
  }

  render() {
    return div();
  }
}
