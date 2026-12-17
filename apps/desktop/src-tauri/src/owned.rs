//! The processes this window owns, and the proof that a port belongs to them.
//!
//! Windows: the Axio server is placed in a Job object that kills every process in it
//! when the job's last handle closes. The window holds that handle, so quitting, or the
//! window crashing, ends the server, its terminals and any assistant it started, and
//! nothing else. A port counts as ours only if every process listening on it is in that
//! job, so a program that happens to hold the port is never trusted and never sent
//! the access secret.
//!
//! Elsewhere there is no job: the server is stopped through its own handle, and a port
//! counts as ours when our child is alive and the page answers as Axio does.

use std::process::Child;

#[cfg(windows)]
mod imp {
    use std::{ffi::c_void, mem, os::windows::io::AsRawHandle, process::Child, ptr};
    use windows_sys::Win32::{
        Foundation::{CloseHandle, BOOL, HANDLE},
        NetworkManagement::IpHelper::GetExtendedTcpTable,
        System::{
            JobObjects::{
                AssignProcessToJobObject, CreateJobObjectW, IsProcessInJob, JobObjectExtendedLimitInformation,
                SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
                JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
            },
            Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION},
        },
    };

    pub struct Job(HANDLE);
    // The handle is only used through the Win32 calls below, which are thread-safe.
    unsafe impl Send for Job {}
    unsafe impl Sync for Job {}

    impl Job {
        pub fn new() -> Option<Job> {
            unsafe {
                let handle = CreateJobObjectW(ptr::null(), ptr::null());
                if handle.is_null() {
                    return None;
                }
                let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = mem::zeroed();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let set = SetInformationJobObject(
                    handle,
                    JobObjectExtendedLimitInformation,
                    &info as *const _ as *const c_void,
                    mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                );
                if set == 0 {
                    CloseHandle(handle);
                    return None;
                }
                Some(Job(handle))
            }
        }

        /// Puts the child in the job. It is called right after spawning, before the
        /// server has started any process of its own.
        pub fn assign(&self, child: &Child) -> bool {
            unsafe { AssignProcessToJobObject(self.0, child.as_raw_handle() as HANDLE) != 0 }
        }

        pub fn contains(&self, pid: u32) -> bool {
            unsafe {
                let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
                if process.is_null() {
                    return false;
                }
                let mut inside: BOOL = 0;
                let ok = IsProcessInJob(process, self.0, &mut inside);
                CloseHandle(process);
                ok != 0 && inside != 0
            }
        }

        /// Ends every process in the job: the server and everything it started.
        pub fn terminate(&self) {
            unsafe {
                TerminateJobObject(self.0, 1);
            }
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }

    /// The process ids listening on 127.0.0.1:`port` (IPv4 listener table).
    pub fn listeners(port: u16) -> Vec<u32> {
        const AF_INET: u32 = 2;
        const TCP_TABLE_OWNER_PID_LISTENER: i32 = 3;
        let mut size: u32 = 0;
        unsafe {
            GetExtendedTcpTable(ptr::null_mut(), &mut size, 0, AF_INET, TCP_TABLE_OWNER_PID_LISTENER, 0);
        }
        if size == 0 {
            return Vec::new();
        }
        // Read as u32 words: a count, then rows of six (state, local address, local
        // port, remote address, remote port, owning pid).
        let mut buffer = vec![0u32; (size as usize).div_ceil(4) + 6];
        let mut bytes = (buffer.len() * 4) as u32;
        let status = unsafe {
            GetExtendedTcpTable(buffer.as_mut_ptr() as *mut c_void, &mut bytes, 0, AF_INET, TCP_TABLE_OWNER_PID_LISTENER, 0)
        };
        if status != 0 {
            return Vec::new();
        }
        let count = buffer[0] as usize;
        let mut pids = Vec::new();
        for row in buffer[1..].chunks_exact(6).take(count) {
            let address = row[1].to_ne_bytes();
            let raw = row[2];
            let local_port = (((raw & 0xff) << 8) | ((raw >> 8) & 0xff)) as u16;
            if local_port == port && (address == [127, 0, 0, 1] || address == [0, 0, 0, 0]) {
                pids.push(row[5]);
            }
        }
        pids
    }
}

pub struct Owned {
    #[cfg(windows)]
    job: Option<imp::Job>,
}

impl Owned {
    /// Takes ownership of a freshly spawned server.
    pub fn adopt(child: &Child) -> Owned {
        #[cfg(windows)]
        {
            let job = imp::Job::new().filter(|job| job.assign(child));
            Owned { job }
        }
        #[cfg(not(windows))]
        {
            let _ = child;
            Owned {}
        }
    }

    /// Whether the whole tree is contained (Windows with a job), for diagnostics.
    pub fn contained(&self) -> bool {
        #[cfg(windows)]
        {
            self.job.is_some()
        }
        #[cfg(not(windows))]
        {
            false
        }
    }

    /// True when `port` is held by our server and by nothing else.
    pub fn holds(&self, child: &Child, port: u16) -> bool {
        #[cfg(windows)]
        {
            let pids = imp::listeners(port);
            if pids.is_empty() {
                return false;
            }
            match &self.job {
                Some(job) => pids.iter().all(|pid| job.contains(*pid)),
                None => pids.iter().all(|pid| *pid == child.id()),
            }
        }
        #[cfg(not(windows))]
        {
            let _ = (child, port);
            true
        }
    }

    /// Stops the server and everything it started.
    pub fn stop(&self, child: &mut Child) {
        #[cfg(windows)]
        if let Some(job) = &self.job {
            job.terminate();
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}
