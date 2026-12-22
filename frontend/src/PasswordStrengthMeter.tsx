import { passwordStrength } from "./passwordStrength";

export function PasswordStrength({value,confirm=""}:{value:string;confirm?:string}) {
 const score=passwordStrength(value);
 return <div className="password-strength" role="status">
  <div className="strength-track"><span style={{width:score*25+"%",background:score>=3?"var(--mint)":score>=2?"var(--gold)":"var(--red)"}}/></div>
  <small>Password strength · {!value?"Enter a password":score>=3?"Good":score>=2?"Fair":"Weak"}</small>
  {confirm&&<small>{value===confirm?"Passwords match":"Passwords do not match"}</small>}
 </div>;
}
