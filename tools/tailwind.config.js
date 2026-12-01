// Configuration Tailwind de la boutique (pages publiques).
// Recompiler static/css/tailwind.css après avoir ajouté des classes :
//   npx tailwindcss@3.4.17 -c tools/tailwind.config.js -i tools/tailwind.input.css -o static/css/tailwind.css --minify
module.exports = {
  content: [
    "./templates/base.html",
    "./templates/home.html",
    "./templates/collection.html",
    "./templates/sur-mesure.html",
    "./templates/maison.html",
    "./templates/contact.html",
    "./templates/_implantations.html",
    "./static/js/main.js",
  ],
  theme: {
    extend: {
      colors: {
        ivory:    "#FFFFFF",
        paper:    "#FAFAFA",
        charcoal: "#0D0D0D",
        leather:  "#000000",
        brass:    "#2A2A2A",
        stone:    "#C7C7C7",
        bordeaux: "#5B2A2E",
      },
      fontFamily: {
        display: ['"Cormorant Garamond"', "serif"],
        body: ['"Jost"', "sans-serif"],
      },
    },
  },
};
