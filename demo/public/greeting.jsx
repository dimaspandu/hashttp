// greeting.jsx — the on-disk source.

// This file is never sent to the browser as-is. The `transformByExtension`
// middleware intercepts any `.jsx` request and runs it through `compileJSX`
// (demo/jsx-transform.js), which rewrites the JSX below into elementBuilder(...)
// calls. The result is served as a JavaScript module, so `main.js` can import it
// like any other module:

//   import Greeting from "./greeting.jsx";
import elementBuilder from "./elementBuilder.js";

export default function Greeting({ name }) {
  return (
    <h1 class="greeting">
      Hello, {name}!
    </h1>
  );
}