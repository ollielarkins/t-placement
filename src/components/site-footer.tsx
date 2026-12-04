export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line bg-white">
      <div className="mx-auto max-w-5xl px-4 py-6 text-sm text-muted sm:px-6">
        <p>
          Need help? Email{" "}
          <a href="mailto:contact@tplacement.co.uk" className="text-teal-dark underline underline-offset-4">
            contact@tplacement.co.uk
          </a>
        </p>
        <p className="mt-2">T-Placement is not affiliated with or endorsed by the Department for Education.</p>
      </div>
    </footer>
  );
}
