// Cale de l'aperçu publié : le JSX compilé appelle jsx()/jsxs(), que React 18 en version navigateur (UMD) ne fournit
// pas ; React.createElement fait le même travail (les enfants passent dans props.children).
const React = window.React

function jsx(type, props, key) {
  return React.createElement(type, key === undefined ? props : Object.assign({}, props, { key }))
}

module.exports = { jsx, jsxs: jsx, Fragment: React.Fragment }
