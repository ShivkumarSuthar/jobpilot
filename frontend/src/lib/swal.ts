/* SweetAlert2 with its stylesheet, as one module that components/Toast.tsx loads on the first popup (dynamic
   import), so neither ships with every page. Don't import this statically. */
import Swal from "sweetalert2";
import "sweetalert2/dist/sweetalert2.min.css";

export default Swal;
