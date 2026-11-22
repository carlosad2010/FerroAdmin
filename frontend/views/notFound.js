export const renderNotFound = (container) => {
  container.innerHTML = `
    <div class="not-found-view" style="text-align: center; padding: 4rem 1rem;">
      <h1 style="font-size: 4rem; margin-bottom: 0.5rem; color: #e53e3e;">404</h1>
      <h2>Página no encontrada</h2>
      <p style="color: #666; margin: 1rem 0 2rem;">La ruta que intentas visitar no existe o fue movida.</p>
      <a href="#/login" class="btn-primary" style="padding: 0.75rem 1.5rem; background: #2563eb; color: #fff; text-decoration: none; border-radius: 4px;">
        Volver al inicio
      </a>
    </div>
  `;
};