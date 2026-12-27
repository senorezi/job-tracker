import Link from "next/link";
import { HOME } from "@/lib/routes";
import styles from "./_components/jobs.module.css";

export default function NotFound() {
  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Page not found</h1>
      <p className={styles.subtitle}>
        There&rsquo;s nothing at this address.{" "}
        <Link href={HOME} className={styles.textLink}>
          See the latest changes
        </Link>
      </p>
    </div>
  );
}
