/*
 * Small script the demo serves under /app.js. The `transformByExtension`
 * middleware minifies it on the fly, so the file on disk stays readable.
 * Use block comments (not //) so minifying to one line stays valid.
 */
function greet(name) {
  const message = "Hello, " + name + "!";
  console.log(message);
  return message;
}

greet("hashttp");