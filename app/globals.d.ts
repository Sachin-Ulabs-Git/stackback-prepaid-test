declare module "*.css";

// Shopify App Bridge Web Components
declare namespace JSX {
  interface IntrinsicElements {
    's-app-nav': React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement>;
    's-link': React.DetailedHTMLProps<
      React.HTMLAttributes<HTMLElement> & {
        href?: string;
        rel?: string;
      },
      HTMLElement
    >;
    'ui-save-bar': React.DetailedHTMLProps<
      React.HTMLAttributes<HTMLElement> & {
        id?: string;
      },
      HTMLElement
    >;
    's-money-field': React.DetailedHTMLProps<
      React.HTMLAttributes<HTMLElement> & {
        label?: string;
        value?: string;
        placeholder?: string;
        name?: string;
        min?: number;
        max?: number;
        step?: string;
        required?: boolean;
        disabled?: boolean;
        readOnly?: boolean;
        error?: string;
        details?: string;
        autocomplete?: string;
        onInput?: (e: any) => void;
        onChange?: (e: any) => void;
        onBlur?: (e: any) => void;
        onFocus?: (e: any) => void;
      },
      HTMLElement
    >;
  }
}

// Shopify global object
declare global {
  interface Window {
    shopify: {
      saveBar: {
        show: (id: string) => void;
        hide: (id: string) => void;
        toggle: (id: string) => void;
        leaveConfirmation: () => void;
      };
      loading: (isLoading: boolean) => void;
    };
  }
  const shopify: Window['shopify'];
}
